// "Install app" button: shown only when Chrome says the game can be installed as an app (PWA),
// hidden once it's installed or when we're already running as the installed app.
let deferredPrompt = null;

export function isInstalledApp() {
  return (
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches
  );
}

export function initInstall(button) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of Chrome's mini-infobar
    deferredPrompt = e;
    if (!isInstalledApp()) button.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    button.classList.add('hidden');
  });
  button.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    button.classList.add('hidden');
  });
}
