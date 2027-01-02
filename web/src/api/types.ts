export interface City {
  id: number
  name: string
  uf: string
}

export interface TripResult {
  trip_id: number
  departure_at: string // ISO 8601, em UTC
  arrival_at: string
  price_cents: number
  capacity: number
  origin_position: number // posições das paradas buscadas na rota
  destination_position: number
}
/** Uma parada de GET /api/trips/{id}. O preço é até a próxima parada: null na última. */
export interface Stop {
  position: number
  city_id: number
  city_name: string
  uf: string
  departure_at: string // ISO 8601, em UTC
  price_to_next_cents: number | null
}

/** Resposta de GET /api/trips/{id}: a viagem com as paradas em ordem. */
export interface TripDetail {
  trip_id: number
  departure_at: string // ISO 8601, em UTC
  capacity: number
  stops: Stop[]
}

/** Formato dos erros de domínio da API. */
export interface ApiError {
  code: string
  message: string
}

export interface User {
  id: number
  email: string
  name: string
}

/**Resposta de login e refresh. */
export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
}
/** Trecho de uma viagem, pelas posições das paradas (origem antes do destino). */
export interface Stretch {
  origin: number
  destination: number
}
/** O trecho de uma viagem específica, para contar os livres de várias de uma vez. */
export interface TripStretch extends Stretch {
  tripId: number
}
export type SeatState = 'free' | 'held' | 'taken' | 'partial'

export interface Seat {
  seat_number: number
  status: SeatState
}

/** Resposta de GET /api/trips/{id}/seats. */
export interface SeatMap {
  trip_id: number
  capacity: number
  seats: Seat[]
}

/** Um item de GET /api/trips/availability: quantos assentos estão livres agora. */
export interface TripAvailability {
  trip_id: number
  capacity: number
  free: number
}

/** Resposta de POST /api/trips/{id}/holds: o assento fica seu até expirar. */
export interface Hold {
  id: number
  trip_id: number
  seat_number: number
  origin_position: number
  destination_position: number
  status: string
  price_cents: number
  expires_at: string // ISO 8601, em UTC
  expires_in_seconds: number // segundos que faltam, pelo relógio do servidor
}

/**
 * Um item de GET /api/reservations: a reserva com o estado do pagamento.
 * Hold vencido já vem como 'expired' (o servidor deriva pelo relógio).
 */
export interface Reservation {
  id: number
  trip_id: number
  seat_number: number
  origin_position: number
  destination_position: number
  status: string
  price_cents: number
  expires_at: string | null // ISO 8601, em UTC
  expires_in_seconds: number | null // segundos que faltam; null se não houver prazo
  payment_status: string | null
}

/** Cenário do gateway simulado, escolhido no modo demonstração. */
export type PayScenario = 'approve' | 'decline' | 'delay'

/** Resultado de um pagamento: o corpo de 200 (approved), 202 (pending) e 402 (declined). */
export interface Payment {
  payment_id: number
  status: string
  reservation_status: string
}
/** Resposta de POST /api/reservations/{id}/cancel. refund_status: none, pending ou refunded. */
export interface CancelResult {
  reservation_id: number
  status: string
  refund_status: string
}
