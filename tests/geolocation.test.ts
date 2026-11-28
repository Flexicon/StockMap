import { describe, expect, it, vi } from 'vitest'
import { getCurrentCoordinates } from '../app/utils/geolocation'

function fakeGeolocation(getCurrentPosition: Geolocation['getCurrentPosition']): Geolocation {
  return {
    clearWatch: vi.fn(),
    getCurrentPosition: vi.fn(getCurrentPosition),
    watchPosition: vi.fn(),
  }
}

describe('getCurrentCoordinates', () => {
  it('resolves the active latitude and longitude', async () => {
    const geolocation = fakeGeolocation((success) => {
      success({ coords: { latitude: 52.2297, longitude: 21.0122 } } as GeolocationPosition)
    })

    await expect(getCurrentCoordinates(geolocation)).resolves.toEqual({
      lat: 52.2297,
      lng: 21.0122,
    })
  })

  it('requests a cached fix without high accuracy', async () => {
    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((success) => {
      success({ coords: { latitude: 0, longitude: 0 } } as GeolocationPosition)
    })

    await getCurrentCoordinates(fakeGeolocation(getCurrentPosition))

    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    )
  })

  it('rejects when the browser reports a location error', async () => {
    const error = new Error('User denied geolocation')
    const geolocation = fakeGeolocation((_success, failure) => {
      failure?.({ code: 1, message: error.message } as GeolocationPositionError)
    })

    await expect(getCurrentCoordinates(geolocation)).rejects.toMatchObject({
      code: 1,
      message: 'User denied geolocation',
    })
  })

  it('rejects when geolocation is not available', async () => {
    await expect(getCurrentCoordinates(undefined)).rejects.toThrow('Geolocation is unavailable')
  })
})
