/* Makes the public site installable. It registers the service worker /sw.js (scope "/") so a browser can offer "Install" and a public page
   that cannot load shows a friendly offline page instead of the browser's error. Besides the share line below, that is all: no network call of its own, no cookie, no
   storage, nothing sent anywhere. It does nothing at all on the private prefixes (the signed-in app and the token pages) -- those are never
   given to the worker either (see /sw.js) -- and nothing if the browser has no service-worker support. */
(function () {
  try {
    if (!("serviceWorker" in navigator)) return
    var path = location.pathname
    var PRIVATE = ["/app/", "/act/", "/p/", "/copy/", "/unsubscribe/", "/ai/", "/api/", "/console/"]
    for (var i = 0; i < PRIVATE.length; i++) {
      if (path === PRIVATE[i].slice(0, -1) || path.indexOf(PRIVATE[i]) === 0) return
    }
    var go = function () {
      try {
        navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(function () {})
      } catch (e) {
        /* never break the page */
      }
    }
    if (document.readyState === "complete") go()
    else window.addEventListener("load", go)
  } catch (e) {
    /* never break the page */
  }
})()

/* DP-25: the "Share VERIDIAN" line at the top of a public page opens the device's share sheet with this site's home address.
   Without a share sheet, or without scripts, it stays an ordinary link. Nothing is sent or stored by the page itself. */
;(function () {
  try {
    document.addEventListener("click", function (event) {
      var link = event.target && event.target.closest && event.target.closest("a.brand-line-share")
      if (!link || !navigator.share) return
      event.preventDefault()
      navigator.share({ title: "VERIDIAN AI DPDP", url: location.origin + "/" }).catch(function () {})
    })
  } catch (e) {
    /* never break the page */
  }
})()
