// Only used for test pictures on GitHub's Mac. Never part of the real app.
localStorage.setItem('du_welcome_dismissed_v1', 'true');
window.addEventListener('error', (e) => console.log('DU-ERROR ' + e.message + ' ' + e.lineno));
window.addEventListener('load', () => {
  const n = document.createElement('div'); n.style.cssText = 'padding:0 0 0 env(safe-area-inset-top);position:fixed;visibility:hidden'; document.body.append(n);
  setTimeout(() => {
    console.log('DU-CHECK ' + JSON.stringify({ apple: window.duApple, speech: 'webkitSpeechRecognition' in window, share: !!navigator.share, mic: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), notif: 'Notification' in window, origin: location.origin, safeTop: getComputedStyle(n).paddingLeft, w: innerWidth, h: innerHeight, scroll: document.documentElement.scrollWidth }));
    const i = document.querySelector('#quick-add input');
    if (i) { i.value = 'Ring mum back'; i.form.requestSubmit(); }
  }, 2500);
  const tabs = [...document.querySelectorAll('nav.bottom-nav button')];
  let k = 0; setInterval(() => { const b = tabs[k++ % tabs.length]; if (b) { b.click(); console.log('DU-TAB ' + b.textContent.trim()); } }, 11000);
});
