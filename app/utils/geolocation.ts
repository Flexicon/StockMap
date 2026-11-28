export type Coordinates = {
  lat: number
  lng: number
}

/**
 * The browser can leave a location request pending indefinitely while the
 * permission prompt is open, so the app applies its own deadline.
 */
export const GEOLOCATION_DEADLINE_MS = 8_000

const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  maximumAge: 0,
  timeout: 10_000,
}

function defaultGeolocation(): Geolocation | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.geolocation
}

export function getCurrentCoordinates(
  geolocation: Geolocation | undefined = defaultGeolocation(),
): Promise<Coordinates> {
  if (!geolocation) return Promise.reject(new Error('Geolocation is unavailable'))

  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      position => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      }),
      reject,
      POSITION_OPTIONS,
    )
  })
}
