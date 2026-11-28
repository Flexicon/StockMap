import type { Pharmacy } from '../../shared/types/pharmacy'
import type { Coordinates } from '../../app/utils/geolocation'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PharmacyMap from '../../app/components/PharmacyMap.vue'
import { GEOLOCATION_DEADLINE_MS } from '../../app/utils/geolocation'

const mocks = vi.hoisted(() => {
  const map = {
    addListener: vi.fn(() => ({ remove: vi.fn() })),
    fitBounds: vi.fn(),
    getBounds: vi.fn(() => null),
    panTo: vi.fn(),
    setOptions: vi.fn(),
  }

  class AdvancedMarkerElement {
    map: unknown
    content: unknown
    addEventListener = vi.fn()

    constructor(options: { content?: unknown, map?: unknown }) {
      this.map = options.map ?? null
      this.content = options.content
    }
  }

  function MapStub() {
    return map
  }

  return {
    AdvancedMarkerElement,
    getCurrentCoordinates: vi.fn<() => Promise<Coordinates>>(),
    loadGoogleMaps: vi.fn(),
    map,
    MapStub,
  }
})

vi.mock('../../app/utils/google-maps', () => ({
  loadGoogleMaps: mocks.loadGoogleMaps,
}))

vi.mock('../../app/utils/geolocation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/utils/geolocation')>()

  return {
    ...actual,
    getCurrentCoordinates: mocks.getCurrentCoordinates,
  }
})

function makePharmacy(overrides: Partial<Pharmacy> = {}): Pharmacy {
  return {
    id: 'pharmacy-1',
    googlePlaceId: 'place-1',
    isStocked: true,
    lastVisitedOn: null,
    cachedName: 'Apteka',
    cachedAddress: 'Somewhere',
    cachedLat: 52.2297,
    cachedLng: 21.0122,
    cachedOpeningHoursPeriods: null,
    cachedOpeningHoursWeekdayText: null,
    googleDetailsCachedAt: null,
    googlePlaceIdRefreshedAt: null,
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
    recentVisits: [],
    ...overrides,
  }
}

function pendingLocation(): Promise<Coordinates> {
  return new Promise<Coordinates>(() => {})
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.loadGoogleMaps.mockResolvedValue({
    maps: { Map: mocks.MapStub },
    marker: { AdvancedMarkerElement: mocks.AdvancedMarkerElement },
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('PharmacyMap location handling', () => {
  it('places the map on tracked pharmacies and gives up after the deadline when the prompt is unanswered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    mocks.getCurrentCoordinates.mockReturnValue(pendingLocation())

    const wrapper = await mountSuspended(PharmacyMap, {
      props: {
        pharmacies: [
          makePharmacy(),
          makePharmacy({ id: 'pharmacy-2', cachedLat: 50.0614, cachedLng: 19.9366 }),
        ],
        selectedId: null,
      },
    })
    await settle()

    expect(mocks.map.fitBounds).toHaveBeenCalledWith({
      north: 52.2297,
      south: 50.0614,
      east: 21.0122,
      west: 19.9366,
    }, 64)
    expect(wrapper.text()).toContain('Finding location')

    await vi.advanceTimersByTimeAsync(GEOLOCATION_DEADLINE_MS)

    expect(wrapper.text()).toContain('Location unavailable')
    expect(wrapper.text()).not.toContain('Finding location')
  })

  it('applies the fallback immediately when the user skips a pending prompt', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let resolveLocation: (position: Coordinates) => void = () => {}
    mocks.getCurrentCoordinates.mockReturnValue(new Promise((resolve) => {
      resolveLocation = resolve
    }))

    const wrapper = await mountSuspended(PharmacyMap, {
      props: {
        pharmacies: [makePharmacy({ cachedLat: 50.0614, cachedLng: 19.9366 })],
        selectedId: null,
      },
    })
    await settle()

    await wrapper.get('button').trigger('click')
    await settle()

    expect(wrapper.text()).toContain('Location unavailable')
    expect(mocks.map.setOptions).toHaveBeenCalledTimes(1)
    expect(mocks.map.setOptions).toHaveBeenCalledWith({ center: { lat: 50.0614, lng: 19.9366 }, zoom: 13 })

    resolveLocation({ lat: 51.1079, lng: 17.0385 })
    await settle()

    expect(wrapper.text()).toContain('Location unavailable')
    expect(mocks.map.setOptions).toHaveBeenCalledTimes(1)
  })

  it('centers on the resolved location', async () => {
    mocks.getCurrentCoordinates.mockResolvedValue({ lat: 51.1079, lng: 17.0385 })

    const wrapper = await mountSuspended(PharmacyMap, {
      props: { pharmacies: [], selectedId: null },
    })
    await flushPromises()

    expect(mocks.map.setOptions).toHaveBeenCalledWith({
      center: { lat: 51.1079, lng: 17.0385 },
      zoom: 13,
    })
    expect(wrapper.text()).not.toContain('Location unavailable')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('recenters when a location fix arrives after the deadline', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let resolveLocation: (position: Coordinates) => void = () => {}
    mocks.getCurrentCoordinates.mockReturnValue(new Promise((resolve) => {
      resolveLocation = resolve
    }))

    const wrapper = await mountSuspended(PharmacyMap, {
      props: { pharmacies: [], selectedId: null },
    })
    await settle()

    await vi.advanceTimersByTimeAsync(GEOLOCATION_DEADLINE_MS)
    expect(wrapper.text()).toContain('Location unavailable')

    resolveLocation({ lat: 51.1079, lng: 17.0385 })
    await settle()

    expect(mocks.map.setOptions).toHaveBeenCalledWith({
      center: { lat: 51.1079, lng: 17.0385 },
      zoom: 13,
    })
    expect(wrapper.text()).not.toContain('Location unavailable')
  })

  it('keeps the camera on a selected pharmacy when a late fix arrives', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let resolveLocation: (position: Coordinates) => void = () => {}
    mocks.getCurrentCoordinates.mockReturnValue(new Promise((resolve) => {
      resolveLocation = resolve
    }))

    const wrapper = await mountSuspended(PharmacyMap, {
      props: {
        pharmacies: [makePharmacy()],
        selectedId: null,
      },
    })
    await settle()

    await wrapper.setProps({ selectedId: 'pharmacy-1' })
    await settle()

    expect(mocks.map.panTo).toHaveBeenCalledWith({ lat: 52.2297, lng: 21.0122 })
    const cameraCalls = mocks.map.setOptions.mock.calls.length

    resolveLocation({ lat: 51.1079, lng: 17.0385 })
    await settle()

    expect(mocks.map.setOptions).toHaveBeenCalledTimes(cameraCalls)
    expect(mocks.map.panTo).toHaveBeenLastCalledWith({ lat: 52.2297, lng: 21.0122 })
    expect(wrapper.text()).not.toContain('Location unavailable')
  })
})
