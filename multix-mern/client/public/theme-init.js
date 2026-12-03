(function () {
  try {
    var stored = localStorage.getItem('multix-theme');
    var theme = stored === 'light' || stored === 'dark' ? stored : null;
    var dark =
      theme === 'dark' ||
      (!theme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.classList.remove('dark');
  }
})();
