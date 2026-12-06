// Catálogo de dispositivos y geometría. Medidas en píxeles CSS (viewport real del dispositivo).

export const DEVICES = [
  // Plegable: w/h es la pantalla exterior (cerrado); fold es la interior (abierto, apaisada de fábrica).
  // Apple: exterior 1398×2034 y interior 2670×1878 px; a 3x son 466×678 y 890×626 puntos.
  { id: 'iphone-duo', name: 'iPhone Duo', group: 'iPhone', w: 466, h: 678, dpr: 3, os: 'ios', frame: 'duo', fold: { w: 890, h: 626, frame: 'duo-open' } },
  { id: 'iphone-18-pro-max', name: 'iPhone 18 Pro Max / 17 Pro Max', group: 'iPhone', w: 440, h: 956, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-18-pro', name: 'iPhone 18 Pro / 17 Pro', group: 'iPhone', w: 402, h: 874, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-air', name: 'iPhone Air', group: 'iPhone', w: 420, h: 912, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-17', name: 'iPhone 17', group: 'iPhone', w: 402, h: 874, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-16-plus', name: 'iPhone 16 Plus / 15 Plus', group: 'iPhone', w: 430, h: 932, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-16', name: 'iPhone 16 / 15', group: 'iPhone', w: 393, h: 852, dpr: 3, os: 'ios', frame: 'island' },
  { id: 'iphone-16e', name: 'iPhone 16e', group: 'iPhone', w: 390, h: 844, dpr: 3, os: 'ios', frame: 'notch' },
  { id: 'iphone-14', name: 'iPhone 14 / 13 / 12', group: 'iPhone', w: 390, h: 844, dpr: 3, os: 'ios', frame: 'notch' },
  { id: 'iphone-13-mini', name: 'iPhone 13 mini / 12 mini', group: 'iPhone', w: 375, h: 812, dpr: 3, os: 'ios', frame: 'notch' },
  { id: 'iphone-11', name: 'iPhone 11 / XR', group: 'iPhone', w: 414, h: 896, dpr: 2, os: 'ios', frame: 'notch' },
  { id: 'iphone-se', name: 'iPhone SE', group: 'iPhone', w: 375, h: 667, dpr: 2, os: 'ios', frame: 'home' },
  { id: 'iphone-8-plus', name: 'iPhone 8 Plus', group: 'iPhone', w: 414, h: 736, dpr: 3, os: 'ios', frame: 'home' },

  { id: 'pixel-11-pro-xl', name: 'Pixel 11 Pro XL / 9 Pro XL', group: 'Android', w: 427, h: 952, dpr: 3, os: 'android', frame: 'punch', model: 'Pixel 11 Pro XL' },
  { id: 'pixel-11-pro', name: 'Pixel 11 Pro / 9 Pro', group: 'Android', w: 410, h: 914, dpr: 3.125, os: 'android', frame: 'punch', model: 'Pixel 11 Pro' },
  { id: 'pixel-9', name: 'Pixel 9 / 8 / 7', group: 'Android', w: 412, h: 915, dpr: 2.625, os: 'android', frame: 'punch', model: 'Pixel 9' },
  { id: 'galaxy-s26-ultra', name: 'Galaxy S26 Ultra / S25 Ultra', group: 'Android', w: 412, h: 891, dpr: 3.5, os: 'android', frame: 'punch', model: 'SM-S938B' },
  { id: 'galaxy-s24-ultra', name: 'Galaxy S24 Ultra', group: 'Android', w: 384, h: 824, dpr: 3.75, os: 'android', frame: 'punch', model: 'SM-S928B' },
  { id: 'galaxy-s24', name: 'Galaxy S25 / S24', group: 'Android', w: 360, h: 780, dpr: 3, os: 'android', frame: 'punch', model: 'SM-S931B' },
  { id: 'galaxy-a55', name: 'Galaxy A55', group: 'Android', w: 384, h: 854, dpr: 2.8125, os: 'android', frame: 'punch', model: 'SM-A556B' },
  { id: 'redmi-note-13', name: 'Redmi Note 13', group: 'Android', w: 393, h: 873, dpr: 2.75, os: 'android', frame: 'punch', model: '23129RAA4G' },
  { id: 'moto-g', name: 'Moto G (2024)', group: 'Android', w: 412, h: 915, dpr: 2.625, os: 'android', frame: 'punch', model: 'moto g 2024' },
  { id: 'galaxy-z-fold5', name: 'Galaxy Z Fold 5 (cerrado)', group: 'Android', w: 344, h: 882, dpr: 2.625, os: 'android', frame: 'punch', model: 'SM-F946B' },

  { id: 'ipad-mini', name: 'iPad mini', group: 'Tablet', w: 744, h: 1133, dpr: 2, os: 'ios', frame: 'tablet' },
  { id: 'ipad-air', name: 'iPad Air 11" / iPad 11"', group: 'Tablet', w: 820, h: 1180, dpr: 2, os: 'ios', frame: 'tablet' },
  { id: 'ipad-pro-11', name: 'iPad Pro 11"', group: 'Tablet', w: 834, h: 1210, dpr: 2, os: 'ios', frame: 'tablet' },
  { id: 'ipad-pro-13', name: 'iPad Pro 13"', group: 'Tablet', w: 1032, h: 1376, dpr: 2, os: 'ios', frame: 'tablet' },
  { id: 'galaxy-tab-s9', name: 'Galaxy Tab S9', group: 'Tablet', w: 800, h: 1280, dpr: 2, os: 'android', frame: 'tablet', model: 'SM-X710' },
  { id: 'surface-pro', name: 'Surface Pro', group: 'Tablet', w: 912, h: 1368, dpr: 2, os: 'windows', frame: 'tablet' },

  { id: 'laptop-hd', name: 'Laptop HD', group: 'Escritorio', w: 1366, h: 768, dpr: 1, os: 'desktop', frame: 'desktop' },
  { id: 'macbook-air-13', name: 'MacBook Air 13"', group: 'Escritorio', w: 1470, h: 956, dpr: 2, os: 'desktop', frame: 'desktop' },
  { id: 'macbook-pro-14', name: 'MacBook Pro 14"', group: 'Escritorio', w: 1512, h: 982, dpr: 2, os: 'desktop', frame: 'desktop' },
  { id: 'macbook-pro-16', name: 'MacBook Pro 16"', group: 'Escritorio', w: 1728, h: 1117, dpr: 2, os: 'desktop', frame: 'desktop' },
  { id: 'monitor-fhd', name: 'Monitor Full HD', group: 'Escritorio', w: 1920, h: 1080, dpr: 1, os: 'desktop', frame: 'desktop' },
  { id: 'monitor-qhd', name: 'Monitor QHD', group: 'Escritorio', w: 2560, h: 1440, dpr: 1, os: 'desktop', frame: 'desktop' },

  { id: 'custom', name: 'Tamaño libre', group: 'Otro', w: 400, h: 800, dpr: 2, os: 'android', frame: 'generic', model: '' },
];

// ids antiguos que ya no existen
export const ALIASES = {
  'iphone-16-pro-max': 'iphone-18-pro-max', 'iphone-16-pro': 'iphone-18-pro',
  'iphone-17-pro-max': 'iphone-18-pro-max', 'iphone-17-pro': 'iphone-18-pro',
  'pixel-9-pro-xl': 'pixel-11-pro-xl', 'galaxy-s25-ultra': 'galaxy-s26-ultra',
};

export const PRESETS = [
  { id: 'ios-android', name: 'iPhone + Android', devices: ['iphone-18-pro', 'pixel-9'] },
  { id: 'duo', name: 'iPhone Duo cerrado + abierto', devices: [{ id: 'iphone-duo', posture: 'closed' }, { id: 'iphone-duo', posture: 'open' }] },
  { id: 'phones', name: 'Todos los tamaños de teléfono', devices: ['iphone-se', 'iphone-16', 'iphone-18-pro-max', 'galaxy-s24'] },
  { id: 'phone-tablet', name: 'Teléfono + tablet', devices: ['iphone-18-pro', 'ipad-air'] },
  { id: 'responsive', name: 'Teléfono, tablet y escritorio', devices: ['iphone-16', 'ipad-mini', 'laptop-hd'] },
  { id: 'apple', name: 'Familia Apple', devices: ['iphone-se', 'iphone-18-pro', 'iphone-duo', 'ipad-mini'] },
  { id: 'android', name: 'Familia Android', devices: ['galaxy-s24', 'pixel-9', 'galaxy-tab-s9'] },
];

export const GEO = {
  none: null,
  lima: { name: 'Lima', lat: -12.0464, lng: -77.0428 },
  cdmx: { name: 'Ciudad de México', lat: 19.4326, lng: -99.1332 },
  bogota: { name: 'Bogotá', lat: 4.711, lng: -74.0721 },
  baires: { name: 'Buenos Aires', lat: -34.6037, lng: -58.3816 },
  santiago: { name: 'Santiago', lat: -33.4489, lng: -70.6693 },
  madrid: { name: 'Madrid', lat: 40.4168, lng: -3.7038 },
  nyc: { name: 'Nueva York', lat: 40.7128, lng: -74.006 },
  sf: { name: 'San Francisco', lat: 37.7749, lng: -122.4194 },
  london: { name: 'Londres', lat: 51.5074, lng: -0.1278 },
  tokyo: { name: 'Tokio', lat: 35.6762, lng: 139.6503 },
};

// bezel: [arriba, derecha, abajo, izquierda]
export const FRAMES = {
  island: { bezel: [13, 13, 13, 13], radius: 66, screenRadius: 54 },
  // iPhone Duo cerrado: la bisagra queda a la izquierda, así que esas esquinas son casi rectas
  // corners/screenCorners: [sup. izq., sup. der., inf. der., inf. izq.] en vertical
  duo: { bezel: [14, 15, 14, 13], radius: 56, screenRadius: 42, corners: [10, 56, 56, 10], screenCorners: [6, 42, 42, 6] },
  'duo-open': { bezel: [16, 16, 16, 16], radius: 48, screenRadius: 32 },
  notch: { bezel: [13, 13, 13, 13], radius: 60, screenRadius: 47 },
  home: { bezel: [74, 17, 74, 17], radius: 56, screenRadius: 3 },
  punch: { bezel: [11, 11, 11, 11], radius: 46, screenRadius: 36 },
  tablet: { bezel: [22, 22, 22, 22], radius: 40, screenRadius: 19 },
  desktop: { bezel: [14, 14, 14, 14], radius: 16, screenRadius: 5 },
  generic: { bezel: [10, 10, 10, 10], radius: 26, screenRadius: 16 },
};

export const byId = new Map(DEVICES.map((d) => [d.id, d]));

// En horizontal el dispositivo gira 90° a la izquierda: el borde superior pasa a la izquierda
export function bezelFor(frame, land) {
  const [t, r, b, l] = FRAMES[frame].bezel;
  return land ? [r, b, l, t] : [t, r, b, l];
}

// Radio de cada esquina [sup. izq., sup. der., inf. der., inf. izq.] del marco o de la pantalla
export function cornersFor(frame, land, screen = false) {
  const f = FRAMES[frame];
  const c = (screen ? f.screenCorners : f.corners) || Array(4).fill(screen ? f.screenRadius : f.radius);
  return land ? [c[1], c[2], c[3], c[0]] : c;
}

const STATUS = { island: 54, duo: 50, notch: 47, home: 20, punch: 32, tablet: 24, 'duo-open': 28 };
const CUTOUT_SIDE = { island: 59, notch: 47 };

// Interfaz de tablet (barra de estado fina, barra de Safari arriba): iPad y la pantalla interior del Duo
const tabletUi = (d) => d.frame === 'tablet' || d.frame === 'duo-open';

// Dispositivo efectivo según la postura: cerrado usa la pantalla exterior; abierto o a medio abrir, la interior
export function withPosture(d, posture) {
  if (!d.fold || posture === 'closed') return d;
  return { ...d, w: d.fold.w, h: d.fold.h, frame: d.fold.frame };
}

const isMobile = (d) => d.os === 'ios' || d.os === 'android';
const hasBars = (d) => isMobile(d) && d.frame !== 'generic';

// Calcula pantalla, barras del sistema y del navegador y el viewport resultante.
// mode: 'full' (pantalla completa) | 'system' (app instalada / PWA) | 'browser' (dentro de Safari o Chrome)
export function layout(d, land, mode, cw, ch) {
  const pw = d.w === 0 || d.id === 'custom' ? cw : d.w;
  const ph = d.h === 0 || d.id === 'custom' ? ch : d.h;
  const sw = land ? ph : pw;
  const sh = land ? pw : ph;
  const L = { sw, sh, status: 0, home: 0, homeOverlay: 0, left: 0, right: 0, topBar: 0, bottomBar: 0, floatBar: false };
  if (hasBars(d)) {
    const ios = d.os === 'ios';
    const tablet = tabletUi(d);
    const phoneLand = land && !tablet;
    const homeH = ios ? (d.frame === 'home' ? 0 : tablet ? 20 : phoneLand ? 21 : 34) : 24;
    if (mode === 'full') {
      if (ios) L.homeOverlay = homeH;
    } else {
      if (!(ios && phoneLand)) L.status = phoneLand ? 24 : STATUS[d.frame];
      if (ios && phoneLand) L.left = L.right = CUTOUT_SIDE[d.frame] || 0;
      if (mode === 'browser' && ios && !tablet && !land) {
        // Safari en iOS 26: la barra flota abajo. Como en el iPhone, la web termina justo encima
        // (lo fijo abajo, como el campo de un chat, nunca queda tapado). Al bajar con el scroll la
        // barra se minimiza a una cápsula y la web gana ese alto (cambia innerHeight, como en iOS).
        L.floatBar = true;
        L.homeOverlay = homeH;
        const home = d.frame === 'home';
        L.bottomBar = home ? 66 : 88;     // margen inferior + barra de 50 + respiro
        L.floatMin = home ? 30 : 44;      // con la barra minimizada
      } else {
        L.home = homeH;
      }
      if (mode === 'browser') {
        if (ios && !tablet && land) L.topBar = 44;
        else if (ios && tablet) L.topBar = 50;
        else if (!ios) L.topBar = 56;
        // Chrome en Android: la barra de direcciones se va con el scroll hacia abajo y vuelve al subir;
        // Safari en iPhone horizontal también esconde la suya
        L.hideTop = !tablet && L.topBar > 0;
      }
    }
  }
  L.top = L.status + L.topBar;
  L.bottom = L.home + L.bottomBar;
  L.vw = sw - L.left - L.right;
  L.vh = sh - L.top - L.bottom;
  return L;
}

export function chromeMajor() {
  const b = navigator.userAgentData?.brands?.find((x) => /Chromium|Google Chrome/.test(x.brand));
  return b?.version || navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] || '140';
}

export function identity(d, major) {
  const tablet = d.frame === 'tablet';
  const brands = [
    { brand: 'Chromium', version: String(major) },
    { brand: 'Google Chrome', version: String(major) },
    { brand: 'Not_A Brand', version: '24' },
  ];
  if (d.os === 'desktop') return { os: 'desktop', ua: null, mobile: false };
  if (d.os === 'ios') {
    // iPadOS pide la versión de escritorio por defecto (Safari se presenta como Mac).
    return tablet
      ? {
          os: 'ios', mobile: true,
          ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
          platform: 'MacIntel', vendor: 'Apple Computer, Inc.', uaData: null,
        }
      : {
          os: 'ios', mobile: true,
          ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
          platform: 'iPhone', vendor: 'Apple Computer, Inc.', uaData: null,
        };
  }
  if (d.os === 'windows') {
    return {
      os: 'windows', mobile: true,
      ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
      platform: 'Win32', vendor: 'Google Inc.',
      uaData: { brands, mobile: false, platform: 'Windows', platformVersion: '15.0.0', model: '', fullVersion: `${major}.0.0.0` },
    };
  }
  const mobile = !tablet;
  return {
    os: 'android', mobile: true,
    ua: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 ${mobile ? 'Mobile ' : ''}Safari/537.36`,
    platform: 'Linux armv81', vendor: 'Google Inc.',
    uaData: { brands, mobile, platform: 'Android', platformVersion: '15.0.0', model: d.model || '', fullVersion: `${major}.0.0.0` },
  };
}
