# ADR 0010: Reserva por trecho e preço somado por perna

- Status: aceito
- Data: 2026-12-10 (design de 2026-12-05; Tasks 49 a 54 da Fase 4)

## Contexto

Até a Fase 3, todo hold cobria o trecho completo da viagem (parada 1 até a última). A
Fase 4 vende qualquer pedaço dela: numa rota A → B → C → D, um passageiro compra A → C e
outro compra C → D no mesmo assento. Três perguntas surgem:

1. Como o cliente diz qual trecho quer?
2. Como calcular o preço do trecho sem vender barato por causa de um dado faltando?
3. Quando um trecho deixa de estar à venda, se o ônibus já saiu da parada 1 mas ainda
   não chegou à parada de origem pedida?

A garantia de "um dono por perna" já existe desde a Fase 2 (ADR 0004): a
`UNIQUE(trip_id, seat_number, leg_index)` e o `INSERT ... ON CONFLICT`. Esta fase não
podia enfraquecê-la nem mudar nenhuma tabela.

## Decisão

- **O trecho é identificado pelas posições das paradas.** O corpo do hold aceita
  `origin_position` e `destination_position`, opcionais. É o que a reserva já guarda e o
  que `legs_for` recebe, então não há conversão entre cidade e posição.
- **Uma validação só: `resolve_stretch`** (`app/booking/legs.py`). Sem nenhum dos dois
  campos, vale o trecho completo (`1` até a última parada), e o fluxo antigo continua
  igual. Só um dos dois, origem igual ou depois do destino, ou posição fora de
  `1..última` dá `InvalidStretch` (422, `invalid_stretch`). A última parada vem do banco,
  por isso a regra fica no serviço e não num `model_validator` do Pydantic (que também
  responderia no formato `{detail: [...]}`, e não no `{code, message}` do domínio).
- **As pernas saem de `legs_for(origem, destino)`, em ordem crescente.** Nenhuma linha do
  `ON CONFLICT` mudou: a Fase 4 só trocou a lista de pernas que entra no laço. Trechos
  que não dividem perna (A → B e B → C) nunca disputam a mesma linha; trechos que dividem
  (A → C e B → D) disputam a perna 2, e o índice único escolhe um vencedor.
- **O preço é uma regra única: `check_fare`** (`app/catalog/fares.py`), usada pela busca e
  pelo hold. A consulta soma os preços e conta os preços presentes ao mesmo tempo:

```sql
SELECT SUM(price_to_next_cents), COUNT(price_to_next_cents)
FROM route_stops
WHERE route_id = :route AND position >= :origin AND position < :destination;
```

  `SUM` ignora `NULL`, então uma perna sem preço deixaria o trecho mais barato sem erro
  nenhum. `COUNT(coluna)` também ignora `NULL` (diferente de `COUNT(*)`): se ele for
  menor que `destino - origem`, falta preço em alguma perna. Nesse caso, ou com `SUM`
  nulo, a regra levanta `RouteFareUnavailable` (500, `route_fare_unavailable`). É 500 e
  não 422 porque o erro é do catálogo, não do passageiro; e a busca inteira falha em vez
  de esconder a viagem, para o defeito aparecer.
- **A última parada pode ter preço nulo.** Ela não tem "próxima parada", e o
  `position < :destination` a deixa fora da soma de qualquer trecho.
- **A venda fecha pela partida da origem pedida.** O hold é recusado com
  `TripAlreadyDeparted` (409) quando `agora >= partida da viagem + offset da parada de
  origem`. Com o ônibus já fora de A, o trecho C → D continua à venda até ele sair de C.
  O cancelamento (ADR 0008) usa a mesma fronteira: `_departure` olha a parada de origem
  da reserva, então uma reserva paga de C → D cancelada antes da saída de C tem estorno
  total.
- **Todas as checagens vêm antes da primeira escrita.** Assento, trecho, partida e preço
  são verificados antes do `INSERT` da reserva. Se qualquer um falha, nada é gravado.

## Alternativas descartadas

- **Identificar o trecho por ids de cidade.** Mais legível numa URL, mas exige converter
  para posição a cada chamada e trata de forma estranha uma rota que passe duas vezes
  pela mesma cidade (hoje proibida por `UNIQUE(route_id, city_id)`, mas é uma regra a
  mais da qual depender).
- **Aceitar posições e ids de cidade.** Dois caminhos de validação para o mesmo
  resultado.
- **Tabela `route_legs` com `price_cents NOT NULL`.** O esquema recusaria o dado ruim na
  entrada, que é o lugar certo. Exige migração com cópia dos preços, reescrita da busca e
  do hold, e fugiria do "sem migração" desta fase. Fica como próximo passo.
- **Trigger que recusa `NULL` fora da última parada.** Também barraria na entrada, mas
  esconde uma regra de negócio dentro do banco, longe do código e dos testes, e é mais
  difícil de ler e manter do que uma coluna `NOT NULL` numa tabela própria.
- **Trocar `NULL` por zero com `COALESCE`.** É justamente o erro que a guarda evita: o
  trecho sairia mais barato em silêncio.
- **Checar a partida pela parada 1.** Simples, mas pararia de vender o fim da viagem
  assim que o ônibus saísse do começo, e o cancelamento negaria estorno a quem ainda nem
  embarcou.

## Consequências

- **A garantia continua no banco.** Os testes de `tests/booking/test_stretch_overlap.py`
  provam, com o engine de 40 conexões: A → C contra B → D, 1 vencedor; A → B e B → C, os
  dois vencem; 100 compradores no trecho 2 → 3, 1 vencedor; A → C vencido retomado por
  B → D, só a perna em comum muda de dono.
- **Os testes percebem o erro, não só passam.** Prova de mutação: com `legs_for`
  devolvendo só a primeira perna, dois testes de sobreposição falharam; com `_departure`
  olhando a parada 1, o cancelamento às 08:59 de um trecho que sai de Campinas às 09:00
  falhou (`tests/payments/test_partial_stretch.py`).
- **A guarda pega preço ausente, não preço zero.** Hoje o banco tem
  `CHECK (price_to_next_cents >= 0)`, então uma perna grátis é aceita. Trocar para `> 0`
  é decisão de negócio (perna grátis pode existir?), não técnica.
- **O banco ainda aceita o dado ruim.** Um `NULL` no meio da rota entra no
  `route_stops`; só ninguém consegue vendê-lo. A descoberta acontece na primeira busca,
  como 500, e não no cadastro do catálogo.
- **Campos desconhecidos no corpo são ignorados.** O Pydantic descarta, por padrão, um
  campo com nome errado (`origin_postion`, por exemplo). Com só um dos dois errado,
  `resolve_stretch` recebe um campo só e responde 422 `invalid_stretch`, o que ainda
  avisa o front. Com os dois errados, nenhum chega, e o hold vira trecho completo sem
  aviso, com cobrança maior. A decisão entre tolerante e estrito (`extra="forbid"`) fica
  para a Branch 2 da Fase 4.
- **Nenhuma tabela mudou.** A Fase 4 não tem migração.

## Próximo passo

Criar `route_legs(route_id, leg_index, price_cents NOT NULL)` a partir de `route_stops`,
com migração em duas etapas (criar e copiar; depois trocar as leituras e remover
`price_to_next_cents`). Com isso o esquema recusa o dado ruim na entrada, e a guarda de
`check_fare` passa a ser uma segunda linha de defesa, não a única.
