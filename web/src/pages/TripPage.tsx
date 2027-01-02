import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { createHold } from '../api/booking'
import { ApiRequestError } from '../api/client'
import type { Hold, Stretch } from '../api/types'
import { useAuth } from '../auth/useAuth'
import BoardState from '../components/BoardState'
import ErrorMessage from '../components/ErrorMessage'
import HeroScene from '../components/HeroScene'
import HoldPanel from '../components/HoldPanel'
import SeatGrid from '../components/SeatGrid'
import StretchPicker from '../components/StretchPicker'
import { useActiveHold } from '../hooks/useActiveHold'
import { useCountdown } from '../hooks/useCountdown'
import { useSeatMap } from '../hooks/useSeatMap'
import { useTrip } from '../hooks/useTrip'

const NOT_FOUND_MESSAGE = 'Viagem não encontrada.'
const SEAT_TAKEN_MESSAGE = 'Esse assento acabou de ser reservado por outra pessoa. Escolha outro.'
const GENERIC_MESSAGE = 'Algo deu errado. Tente de novo.'

/** Só inteiros positivos escritos com dígitos: "1e3", "1.5" e "-3" não valem. */
function parsePositive(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) {
    return null
  }
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/** O trecho vem de ?de=&ate=. Par incompleto ou inválido vale como a viagem inteira. */
function parseStretch(params: URLSearchParams): Stretch | undefined {
  const origin = parsePositive(params.get('de'))
  const destination = parsePositive(params.get('ate'))
  if (origin === null || destination === null || origin >= destination) {
    return undefined
  }
  return { origin, destination }
}

function SeatPicker({ tripId, stretch }: { tripId: number; stretch: Stretch | undefined }) {
  const { state, reload } = useSeatMap(tripId, stretch)
  const trip = useTrip(tripId)
  const { status } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  // O assento escolhido vale só para o trecho em que foi escolhido.
  const stretchKey = `${stretch?.origin}:${stretch?.destination}`
  const [choice, setChoice] = useState<{ key: string; seat: number } | null>(null)
  const selected = choice?.key === stretchKey ? choice.seat : null
  const [hold, setHold] = useState<Hold | null>(null)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // O estado só muda na próxima renderização; o ref bloqueia um segundo envio no mesmo instante.
  const sending = useRef(false)
  const request = useRef<AbortController | null>(null)
  const resumed = useActiveHold(tripId, status === 'authenticated', stretch)
  const [dismissedId, setDismissedId] = useState<number | null>(null)
  // O hold da tela: o que a pessoa acabou de criar ou o que o servidor devolveu ao carregar.
  const active = hold ?? (resumed.hold && resumed.hold.id !== dismissedId ? resumed.hold : null)
  const seconds = useCountdown(active)

  // Sair da página no meio da reserva cancela o pedido.
  useEffect(() => {
    return () => request.current?.abort()
  }, [])

  function goToLogin() {
    // Guarda o caminho com o trecho (texto), para o Entrar saber para onde voltar.
    void navigate('/entrar', { state: { from: `${location.pathname}${location.search}` } })
  }

  async function reserve() {
    if (selected === null || sending.current) {
      return
    }
    if (status !== 'authenticated') {
      goToLogin()
      return
    }
    sending.current = true
    setPending(true)
    setNotice(null)
    const controller = new AbortController()
    request.current = controller

    try {
      setHold(await createHold(tripId, selected, controller.signal, stretch))
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }
      if (error instanceof ApiRequestError && error.status === 401) {
        goToLogin()
        return
      }
      if (error instanceof ApiRequestError && error.code === 'seat_unavailable') {
        setNotice(SEAT_TAKEN_MESSAGE)
        setChoice(null)
        reload()
        return
      }
      setNotice(error instanceof ApiRequestError ? error.message : GENERIC_MESSAGE)
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  function chooseAnother() {
    // O hold retomado continuaria vindo do servidor: guardamos o id para não mostrá-lo de novo.
    setDismissedId(active?.id ?? null)
    setHold(null)
    setChoice(null)
    setNotice(null)
    reload()
  }

  function select(seatNumber: number) {
    setChoice({ key: stretchKey, seat: seatNumber })
    setNotice(null)
  }

  function changeStretch(next: Stretch) {
    setNotice(null)
    // O painel é do trecho anterior; ao voltar, a reserva é lida de novo do servidor.
    setHold(null)
    // replace: o botão voltar continua levando à busca, e não a cada trecho já visto.
    void navigate(`${location.pathname}?de=${next.origin}&ate=${next.destination}`, {
      replace: true,
    })
  }

  function seats() {
    if (active && seconds !== null) {
      return seconds > 0 ? (
        <HoldPanel hold={active} seconds={seconds} />
      ) : (
        <div className="quadro quadro-estado">
          <ErrorMessage>Sua reserva expirou.</ErrorMessage>
          <button type="button" className="botao botao-quadro" onClick={chooseAnother}>
            Escolher outro assento
          </button>
        </div>
      )
    }
    if (state.status === 'loading' || !resumed.ready) {
      return <p role="status">Carregando assentos</p>
    }
    if (state.status === 'error') {
      const retry = state.error.code === 'network_error' ? reload : undefined
      return <BoardState kind="error" message={state.error.message} onRetry={retry} />
    }
    return (
      <>
        <SeatGrid seats={state.seatMap.seats} selected={selected} onSelect={select} />
        <p>
          {selected === null ? 'Nenhum assento selecionado.' : `Assento ${selected} selecionado.`}
        </p>
        {notice ? <ErrorMessage>{notice}</ErrorMessage> : null}
        {selected !== null ? (
          <button
            type="button"
            className="botao"
            disabled={pending || status === 'loading'}
            onClick={() => void reserve()}
          >
            {status === 'anonymous'
              ? `Entrar para reservar o assento ${selected}`
              : `Reservar assento ${selected}`}
          </button>
        ) : null}
      </>
    )
  }

  // Os seletores ficam fora de seats(): continuam na tela, com o foco, enquanto o mapa recarrega.
  return (
    <>
      {trip ? (
        <StretchPicker trip={trip} stretch={stretch} disabled={pending} onChange={changeStretch} />
      ) : null}
      {seats()}
    </>
  )
}

function TripPage() {
  const { tripId } = useParams()
  const [params] = useSearchParams()
  const id = parsePositive(tripId)
  const stretch = parseStretch(params)

  return (
    <section>
      <HeroScene title="Escolher assento" />
      <p className="voltar">
        <Link to="/">Voltar à busca</Link>
      </p>
      {id === null ? (
        <BoardState kind="error" message={NOT_FOUND_MESSAGE} />
      ) : (
        // A chave zera tudo quando a URL passa para outra viagem.
        <SeatPicker key={id} tripId={id} stretch={stretch} />
      )}
    </section>
  )
}

export default TripPage
