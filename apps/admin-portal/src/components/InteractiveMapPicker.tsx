import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Minus, Plus } from 'lucide-react';

interface InteractiveMapPickerProps {
  lat: number;
  lng: number;
  radiusMeters: number;
  onChangeCoords: (lat: number, lng: number) => void;
  onStatus?: (msg: string) => void;
}

export function InteractiveMapPicker({
  lat,
  lng,
  radiusMeters,
  onChangeCoords,
  onStatus,
}: InteractiveMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const myLocMarkerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const onChangeRef = useRef(onChangeCoords);
  onChangeRef.current = onChangeCoords;

  const [layerMode, setLayerMode] = useState<'street' | 'satellite'>('street');
  const [locating, setLocating] = useState(false);
  const [myCoords, setMyCoords] = useState<[number, number] | null>(null);

  const showMyLocationOnMap = (myLat: number, myLng: number, flyAndSelect = false) => {
    const map = mapRef.current;
    if (!map) return;

    const myIcon = L.divIcon({
      className: '',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<div title="Lokasi Anda Saat Ini" style="width:18px;height:18px;border-radius:9999px;background:#2563eb;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(37,99,235,0.28);"></div>`,
    });

    if (myLocMarkerRef.current) {
      myLocMarkerRef.current.setLatLng([myLat, myLng]);
    } else {
      myLocMarkerRef.current = L.marker([myLat, myLng], {
        icon: myIcon,
        interactive: true,
        zIndexOffset: 500,
      })
        .bindTooltip('Lokasi Anda Saat Ini', { direction: 'top', offset: [0, -8] })
        .addTo(map);
    }

    setMyCoords([myLat, myLng]);
    if (flyAndSelect) {
      map.setView([myLat, myLng], 18, { animate: true });
      onChangeRef.current(myLat, myLng);
    }
  };

  // Initialize Leaflet map once (with compact custom controls instead of huge default zoom)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 17,
      zoomControl: false,
      attributionControl: false,
    });

    const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 20,
    });
    streetLayer.addTo(map);
    tileLayerRef.current = streetLayer;

    const pinIcon = L.divIcon({
      className: '',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      html: `<div style="width:26px;height:26px;border-radius:9999px;background:#0F172A;border:3px solid #2563EB;box-shadow:0 4px 12px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;"><div style="width:7px;height:7px;border-radius:9999px;background:#ffffff;"></div></div>`,
    });

    const marker = L.marker([lat, lng], {
      draggable: true,
      icon: pinIcon,
      zIndexOffset: 600,
    }).addTo(map);

    const circle = L.circle([lat, lng], {
      radius: Math.max(20, radiusMeters),
      color: '#2563EB',
      weight: 2,
      fillColor: '#2563EB',
      fillOpacity: 0.16,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onChangeRef.current(e.latlng.lat, e.latlng.lng);
    });

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChangeRef.current(pos.lat, pos.lng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    const resizeTimer = setTimeout(() => map.invalidateSize(), 150);

    // Quietly show current device blue dot on the map if permission is already granted
    if (navigator.geolocation && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((res) => {
          if (res.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              (pos) => showMyLocationOnMap(pos.coords.latitude, pos.coords.longitude, false),
              () => undefined,
              { enableHighAccuracy: true, timeout: 6000 }
            );
          }
        })
        .catch(() => undefined);
    }

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      myLocMarkerRef.current = null;
      circleRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  // Switch Street vs Satellite tiles cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const nextLayer =
      layerMode === 'satellite'
        ? L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            { maxZoom: 19 }
          )
        : L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 20,
          });
    nextLayer.addTo(map);
    tileLayerRef.current = nextLayer;
  }, [layerMode]);

  // Sync marker, radius circle, and map center when props update externally
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    if (!map || !marker || !circle) return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const currentPos = marker.getLatLng();
    const movedSignificantly =
      Math.abs(currentPos.lat - lat) > 0.00001 || Math.abs(currentPos.lng - lng) > 0.00001;

    marker.setLatLng([lat, lng]);
    circle.setLatLng([lat, lng]);
    circle.setRadius(Math.max(20, radiusMeters));

    if (movedSignificantly) {
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  }, [lat, lng, radiusMeters]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      onStatus?.('Browser tidak mendukung GPS');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        showMyLocationOnMap(pos.coords.latitude, pos.coords.longitude, true);
        onStatus?.(`Titik dipindah ke lokasi saat ini (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setLocating(false);
        onStatus?.('Izin lokasi belum aktif pada browser');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
      <div ref={containerRef} className="z-0 h-56 w-full" />

      {/* Top Overlay: Hint + Street/Satellite Toggle */}
      <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-[400] flex items-center justify-between gap-2">
        <span className="rounded-lg bg-[#0F172A]/85 px-2.5 py-1 text-[10px] font-semibold text-white shadow backdrop-blur-md">
          Klik peta / geser pin • {myCoords ? 'Titik biru = Lokasi Anda' : 'Pilih titik lokasi'}
        </span>
        <div className="pointer-events-auto inline-flex rounded-lg border border-white/20 bg-[#0F172A]/85 p-0.5 text-[10px] font-bold text-white shadow backdrop-blur-md">
          <button
            type="button"
            onClick={() => setLayerMode('street')}
            className={`rounded-md px-2 py-0.5 ${
              layerMode === 'street' ? 'bg-[#2563EB] text-white' : 'text-white/75'
            }`}
          >
            Jalan
          </button>
          <button
            type="button"
            onClick={() => setLayerMode('satellite')}
            className={`rounded-md px-2 py-0.5 ${
              layerMode === 'satellite' ? 'bg-[#2563EB] text-white' : 'text-white/75'
            }`}
          >
            Satelit
          </button>
        </div>
      </div>

      {/* Compact Bottom-Right Controls: Lokasi Saat Ini + Small Zoom +/- */}
      <div className="pointer-events-auto absolute bottom-2.5 right-2.5 z-[400] flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleLocateMe}
          title="Gunakan Lokasi Saat Ini"
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-[#0F172A]/90 px-2 text-[10px] font-bold text-white shadow-md backdrop-blur-md transition hover:bg-[#1E293B]"
        >
          <LocateFixed className={`h-3 w-3 text-[#60A5FA] ${locating ? 'animate-spin' : ''}`} />
          <span>{locating ? 'Mencari...' : 'Lokasi Saya'}</span>
        </button>

        <div className="inline-flex overflow-hidden rounded-lg border border-white/15 bg-[#0F172A]/90 shadow-md backdrop-blur-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            title="Perbesar (+)"
            className="flex h-7 w-7 items-center justify-center text-white transition hover:bg-white/15"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="h-7 w-px bg-white/15" />
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            title="Perkecil (-)"
            className="flex h-7 w-7 items-center justify-center text-white transition hover:bg-white/15"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
