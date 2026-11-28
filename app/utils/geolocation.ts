export type Coordinates = {
  lat: number
  lng: number
}

const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  maximumAge: 60_000,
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
