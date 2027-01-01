// 인터넷이 없어도 열리도록 화면 파일을 저장해 둡니다. 계획과 기록은 여기 저장되지 않습니다.
const CACHE = 'planner-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// 첫 방문 때는 서비스 워커보다 먼저 받은 파일이 있으므로, 화면이 목록을 알려 줍니다.
self.addEventListener('message', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(event.data.map((url) => cache.add(url)))),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  // 파일 이름에 해시가 붙는 assets는 저장본 먼저, 나머지는 최신본 먼저 씁니다.
  const hashed = new URL(request.url).pathname.includes('/assets/')
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      if (hashed) {
        const saved = await cache.match(request, { ignoreVary: true })
        if (saved) return saved
      }
      try {
        const response = await fetch(request)
        if (response.ok) event.waitUntil(cache.put(request, response.clone()))
        return response
      } catch (error) {
        const saved = await cache.match(request, { ignoreSearch: true, ignoreVary: true })
        if (saved) return saved
        throw error
      }
    })(),
  )
})
