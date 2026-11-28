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
      v-if="locationUnavailable"
      class="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-[var(--color-surface)]/95 px-4 py-2 text-sm font-bold text-[var(--color-ink-muted)] shadow-lg"
    >
      Location unavailable
    </div>
  </div>
</template>

<script setup lang="ts">
import type { MarkerState, Pharmacy } from '~~/shared/types/pharmacy'
import { getPharmacyMarkerState } from '~~/shared/utils/marker-state'
import { getCurrentCoordinates, type Coordinates } from '../utils/geolocation'
import { loadGoogleMaps, type GoogleMapsApi } from '../utils/google-maps'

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
const locationUnavailable = ref(false)
let map: google.maps.Map | null = null
let mapsApi: GoogleMapsApi | null = null
let markers: google.maps.marker.AdvancedMarkerElement[] = []
let markerPharmacyIds: string[] = []
let awaitingFallbackFit = false

onMounted(async () => {
  const locationRequest = requestLocation()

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

    emit('ready', map)
    renderMarkers()
  }
  catch (err) {
    console.error('Map load failure:', err)
    error.value = 'Map unavailable'
  }
  finally {
    loading.value = false
  }

  const position = await locationRequest
  if (!map) return

  if (position) {
    map.setOptions({ center: position, zoom: mapZoom() })
    return
  }

  locationUnavailable.value = true
  awaitingFallbackFit = true
  fitToPharmacies()
})

watch(() => props.pharmacies, () => {
  renderMarkers()
  fitToPharmacies()
}, { deep: true })
watch(() => props.selectedId, () => {
  highlightSelected()
  panToSelected()
})

async function requestLocation(): Promise<Coordinates | null> {
  try {
    return await getCurrentCoordinates()
  }
  catch (err) {
    console.warn('Geolocation unavailable:', err)
    return null
  }
}

function mapZoom(): number {
  return Number(config.public.defaultMapZoom || 13)
}

function fitToPharmacies() {
  if (!map || !awaitingFallbackFit) return

  const positions = props.pharmacies
    .map(pharmacyPosition)
    .filter((position): position is google.maps.LatLngLiteral => position !== null)
  if (!positions.length) return

  awaitingFallbackFit = false

  if (positions.length === 1) {
    map.setOptions({ center: positions[0], zoom: mapZoom() })
    return
  }

  const bounds = new google.maps.LatLngBounds()
  positions.forEach(position => bounds.extend(position))
  map.fitBounds(bounds, 64)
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
