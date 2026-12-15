// Draft-only behaviour: badge tilt on pointer, and the mobile dock.
(function () {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Tilt the badge toward the pointer (desktop, fine pointers only)
    const badge = document.getElementById('badge');
    if (badge && !reduce && window.matchMedia('(pointer: fine)').matches) {
        document.addEventListener('pointermove', (e) => {
            const r = badge.getBoundingClientRect();
            const dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth;
            const dy = (e.clientY - (r.top + r.height / 2)) / window.innerHeight;
            badge.style.setProperty('--tilt-y', (dx * 14).toFixed(2) + 'deg');
            badge.style.setProperty('--tilt-x', (-dy * 14).toFixed(2) + 'deg');
            badge.style.animation = 'none';
        }, { passive: true });
    }

    // Show the sticky button only when the main one is off-screen
    const hero = document.getElementById('cta-btn-hero');
    const dock = document.getElementById('dock');
    if (hero && dock && 'IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            const show = !entry.isIntersecting;
            dock.classList.toggle('show', show);
            dock.setAttribute('aria-hidden', String(!show));
            dock.querySelector('a').tabIndex = show ? 0 : -1;
        }).observe(hero);
    }
})();
