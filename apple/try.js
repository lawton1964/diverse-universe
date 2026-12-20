// Only used for test pictures on GitHub's Mac. Never part of the real app.
localStorage.setItem('du_welcome_dismissed_v1', 'true');
window.addEventListener('load', () => setTimeout(() => {
  const i = document.querySelector('#quick-add input');
  const out = { apple: window.duApple, sw: 'serviceWorker' in navigator, speech: 'webkitSpeechRecognition' in window, share: !!navigator.share, share_files: !!navigator.canShare, mic: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), notif: 'Notification' in window, origin: location.origin, top: getComputedStyle(document.documentElement).getPropertyValue('--sat'), w: innerWidth, h: innerHeight, scroll: document.documentElement.scrollWidth, wasm: typeof WebAssembly };
  console.log('DU-CHECK ' + JSON.stringify(out));
  if (i) { i.value = 'Ring mum back'; i.form.requestSubmit(); }
}, 5000));
