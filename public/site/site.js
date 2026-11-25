(() => {
  const menu = document.querySelector('[data-menu]');
  const links = document.querySelector('[data-nav]');
  menu?.addEventListener('click', () => {
    const open = links?.classList.toggle('open') ?? false;
    menu.setAttribute('aria-expanded', String(open));
  });

  const contactForm = document.querySelector('[data-contact-form]');
  contactForm?.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(contactForm);
    const name = String(data.get('name') || '').trim();
    const email = String(data.get('email') || '').trim();
    const message = String(data.get('message') || '').trim();
    const subject = encodeURIComponent(`CM Library website message from ${name}`);
    const body = encodeURIComponent(`${message}\n\nFrom: ${name}\nEmail: ${email}`);
    window.location.href = `mailto:abhishekmewada9119@gmail.com?subject=${subject}&body=${body}`;
  });

  const apiBase = ['8084', '8085'].includes(location.port)
    ? `${location.protocol}//${location.hostname}:4000/v1`
    : `${location.origin}/v1`;
  const libraryHosts = document.querySelectorAll('[data-libraries]');
  const statsHost = document.querySelector('[data-stats]');
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  if (libraryHosts.length || statsHost) {
    fetch(`${apiBase}/libraries/active`).then(response => {
      if (!response.ok) throw new Error('Could not load library details.');
      return response.json();
    }).then(libraries => {
      if (statsHost) statsHost.innerHTML = `<div class="stat"><strong>${libraries.length}</strong><span>Approved libraries</span></div><div class="stat"><strong>${libraries.reduce((sum, x) => sum + (Number(x.seatCount) || 0), 0).toLocaleString('en-IN')}</strong><span>Seats listed</span></div><div class="stat"><strong>${libraries.reduce((sum, x) => sum + (Number(x.activeMembers) || 0), 0).toLocaleString('en-IN')}</strong><span>Active members</span></div>`;
      const cards = libraries.length ? libraries.map(library => `<article class="lib-card"><h3>${esc(library.name)}</h3><p class="lib-place">${esc(library.place)}</p><div class="lib-metrics"><div class="metric"><strong>${Number(library.seatCount) || 0}</strong><span>Total seats</span></div><div class="metric"><strong>${Number(library.activeMembers) || 0}</strong><span>Active members</span></div></div><a class="button ghost button-gap" href="/signup">Join this library</a></article>`).join('') : '<div class="empty">No approved libraries are listed yet. Please check again later.</div>';
      libraryHosts.forEach(host => { host.innerHTML = cards; });
    }).catch(() => {
      if (statsHost) statsHost.innerHTML = '<div class="stat"><strong>Live</strong><span>Library details load from CM Library</span></div>';
      libraryHosts.forEach(host => { host.innerHTML = '<div class="empty">Library details are temporarily unavailable. Please try again shortly.</div>'; });
    });
  }
})();
