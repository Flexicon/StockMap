<template>
  <div class="relative h-full w-full overflow-hidden bg-[var(--color-brand-mint)]">
    <div
      ref="mapEl"
      class="h-full w-full"
    />

    <div
      v-if="loading"
      class="absolute inset-0 grid place-items-center bg-[var(--color-brand-cream)]/75 text-sm font-semibold text-[var(--color-ink-muted)]"
    />

    <div
      v-if="error"
      class="absolute left-1/2 top-1/2 max-w-64 -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-center font-semibold text-[var(--color-ink)] shadow-xl"
    >
      {{ error }}
    </div>

    <div
      v-if="!error && locationStatus !== 'located'"
      class="absolute bottom-4 left-1/2 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--color-surface)]/95 px-4 py-2 text-sm font-bold text-[var(--color-ink-muted)] shadow-lg"
    >
      <span>{{ locationStatus === 'locating' ? 'Finding location…' : 'Location unavailable' }}</span>
      <button
        v-if="locationStatus === 'locating'"
        class="shrink-0 underline decoration-2 underline-offset-2"
        type="button"
        aria-label="Continue without location"
        @click="skipLocation"
      >
        Skip
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MarkerState, Pharmacy } from '~~/shared/types/pharmacy'
import { getPharmacyMarkerState } from '~~/shared/utils/marker-state'
import { getCurrentCoordinates, GEOLOCATION_DEADLINE_MS, type Coordinates } from '../utils/geolocation'
import { loadGoogleMaps, type GoogleMapsApi } from '../utils/google-maps'

const MAP_FIT_PADDING = 64

const props = defineProps<{
  pharmacies: Pharmacy[]
  selectedId: string | null
}>()

const emit = defineEmits<{
  ready: [map: google.maps.Map]
  select: [pharmacy: Pharmacy]
}>()

const config = useRuntimeConfig()
const mapEl = ref<HTMLElement | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const locationStatus = ref<'locating' | 'located' | 'unavailable'>('locating')
let map: google.maps.Map | null = null
let mapsApi: GoogleMapsApi | null = null
let markers: google.maps.marker.AdvancedMarkerElement[] = []
let markerPharmacyIds: string[] = []
let locationPosition: Coordinates | null = null
let locationSkipped = false
// A user pan or pharmacy selection owns the camera, so a late location fix cannot move it.
let cameraClaimed = false
let awaitingInitialView = true
let locationDeadline: ReturnType<typeof setTimeout> | null = null

onMounted(async () => {
  startLocation()

  try {
    mapsApi = await loadGoogleMaps(config.public.googleMapsBrowserKey)
    if (!mapEl.value) return

    map = new mapsApi.maps.Map(mapEl.value, {
      clickableIcons: false,
      fullscreenControl: false,
      mapId: config.public.googleMapsMapId,
      mapTypeControl: false,
      streetViewControl: false,
    })
    map.addListener('dragstart', () => {
      cameraClaimed = true
    })

    emit('ready', map)
    renderMarkers()
    applyLocation()
    fitToPharmacies()
  }
  catch (err) {
    console.error('Map load failure:', err)
    error.value = 'Map unavailable'
  }
  finally {
    loading.value = false
  }
})

onBeforeUnmount(clearLocationDeadline)

watch(() => props.pharmacies, () => {
  renderMarkers()
  fitToPharmacies()
}, { deep: true })
watch(() => props.selectedId, () => {
  highlightSelected()
  panToSelected()
})

function startLocation() {
  locationDeadline = setTimeout(() => {
    locationDeadline = null
    if (locationStatus.value !== 'locating') return

    locationStatus.value = 'unavailable'
    fitToPharmacies()
  }, GEOLOCATION_DEADLINE_MS)

  getCurrentCoordinates().then(
    (position) => {
      clearLocationDeadline()
      locationPosition = position
      applyLocation()
    },
    (err) => {
      clearLocationDeadline()
      console.warn('Geolocation unavailable:', err)
      locationStatus.value = 'unavailable'
      fitToPharmacies()
    },
  )
}

function applyLocation() {
  if (!map || !locationPosition || locationSkipped) return

  locationStatus.value = 'located'
  awaitingInitialView = false

  if (cameraClaimed) return

  map.setOptions({ center: locationPosition, zoom: mapZoom() })
}

function skipLocation() {
  locationSkipped = true
  locationStatus.value = 'unavailable'
  clearLocationDeadline()
  fitToPharmacies()
}

function clearLocationDeadline() {
  if (locationDeadline === null) return

  clearTimeout(locationDeadline)
  locationDeadline = null
}

function mapZoom(): number {
  return Number(config.public.defaultMapZoom || 13)
}

function fitToPharmacies() {
  if (!map || !awaitingInitialView || cameraClaimed) return

  const positions = props.pharmacies
    .map(pharmacyPosition)
    .filter((position): position is google.maps.LatLngLiteral => position !== null)
  if (!positions.length) return

  awaitingInitialView = false

  if (positions.length === 1) {
    map.setOptions({ center: positions[0], zoom: mapZoom() })
    return
  }

  map.fitBounds(boundsFor(positions), MAP_FIT_PADDING)
}

function boundsFor(positions: google.maps.LatLngLiteral[]): google.maps.LatLngBoundsLiteral {
  return {
    north: Math.max(...positions.map(position => position.lat)),
    south: Math.min(...positions.map(position => position.lat)),
    east: Math.max(...positions.map(position => position.lng)),
    west: Math.min(...positions.map(position => position.lng)),
  }
}

function renderMarkers() {
  if (!map || !mapsApi) return

  markers.forEach((marker) => {
    marker.map = null
  })
  markers = []
  markerPharmacyIds = []

  props.pharmacies.forEach((pharmacy) => {
    const position = pharmacyPosition(pharmacy)
    if (!position) return

    const state = getPharmacyMarkerState(pharmacy)
    const marker = new mapsApi!.marker.AdvancedMarkerElement({
      content: markerContent(state, pharmacy.id === props.selectedId),
      gmpClickable: true,
      map,
      position,
      title: pharmacy.cachedName ?? 'Pharmacy',
    })

    marker.addEventListener('gmp-click', () => emit('select', pharmacy))
    markers.push(marker)
    markerPharmacyIds.push(pharmacy.id)
  })

  highlightSelected()
}

function highlightSelected() {
  if (!mapsApi) return

  markerPharmacyIds.forEach((pharmacyId, index) => {
    const pharmacy = props.pharmacies.find(item => item.id === pharmacyId)
    const marker = markers[index]
    if (!marker || !pharmacy) return

    marker.content = markerContent(getPharmacyMarkerState(pharmacy), pharmacy.id === props.selectedId)
  })
}

function panToSelected() {
  if (!map || !props.selectedId) return

  const pharmacy = props.pharmacies.find(item => item.id === props.selectedId)
  if (!pharmacy) return

  const position = pharmacyPosition(pharmacy)
  if (!position) return

  cameraClaimed = true
  map.panTo(position)
}

function pharmacyPosition(pharmacy: Pharmacy): google.maps.LatLngLiteral | null {
  if (typeof pharmacy.cachedLat !== 'number' || typeof pharmacy.cachedLng !== 'number') return null

  return { lat: pharmacy.cachedLat, lng: pharmacy.cachedLng }
}

function markerContent(state: MarkerState, selected: boolean): HTMLElement {
  const marker = document.createElement('span')
  marker.className = 'block rounded-full shadow-lg shadow-teal-950/20'
  marker.style.width = selected ? '26px' : '20px'
  marker.style.height = selected ? '26px' : '20px'
  marker.style.background = markerColor(state)
  marker.style.border = `${selected ? 4 : 3}px solid ${selected ? '#173b3a' : '#ffffff'}`

  return marker
}

function markerColor(state: MarkerState): string {
  const colors: Record<MarkerState, string> = {
    'default': '#5ecfc3',
    'closed': '#8f9696',
    'not-stocked': '#a6adad',
    'visited-hot': '#d94f45',
    'visited-warm': '#f47a45',
    'visited-aging': '#d8c94a',
    'visited-stale': '#7fbd6a',
  }

  return colors[state]
}
</script>
