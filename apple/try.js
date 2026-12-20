// Only used for test pictures on GitHub's Mac. Never part of the real app.
localStorage.setItem('du_welcome_dismissed_v1', 'true');
window.addEventListener('error', (e) => console.log('DU-ERROR ' + e.message + ' ' + e.lineno));
window.duSt = document.createElement('style'); window.duSt.textContent = '#reel, .reel { display: none !important }'; document.documentElement.append(window.duSt);
window.addEventListener('load', () => {
  setInterval(() => { document.documentElement.classList.remove('gated'); document.body.classList.remove('gated'); }, 200); document.body.style.overflow = '';
  const n = document.createElement('div'); n.style.cssText = 'padding:0 0 0 env(safe-area-inset-top);position:fixed;visibility:hidden'; document.body.append(n);
  setTimeout(() => {
    const note = (t) => { const d = document.createElement('pre'); d.style.cssText = 'word-break:break-all;position:fixed;left:8px;right:8px;top:45%;z-index:99999;background:#fff;font-size:11px;white-space:pre-wrap;border:1px solid'; d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 12000); };
    note(JSON.stringify({ apple: window.duApple, speech: 'webkitSpeechRecognition' in window, share: !!navigator.share, mic: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), notif: 'Notification' in window, origin: location.origin, safeTop: getComputedStyle(n).paddingLeft, w: innerWidth, h: innerHeight, scroll: document.documentElement.scrollWidth }));
    const i = document.querySelector('#quick-add input');
    if (i) { i.value = 'Ring mum back'; i.form.requestSubmit(); }
  }, 2500);
  const tabs = [...document.querySelectorAll('nav.bottom-nav button')];
  let k = 0; setInterval(() => { const b = tabs[k++ % tabs.length]; if (b) { b.click(); console.log('DU-TAB ' + b.textContent.trim()); } }, 11000);
});
