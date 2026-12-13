/* ============================================
   CATY LANDING PAGE — Conversion Optimised
   ============================================ */

// ============================================
// SUPABASE CONFIG
// ============================================
const SUPABASE_URL = 'https://wmiydawnybullqwnuqvq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_9qzgTB6orAb-MSJO8s5qAg_2XLRxTOL';

// ============================================
// CONFIG
// ============================================
const CONFIG = {
    SESSION_KEY: 'stella_session',
    SESSION_SEEN_KEY: 'stella_session_seen',
    AGE_VERIFIED_KEY: 'stella_age_verified',
    VISIT_KEY: 'stella_visit_row',
    // A visitor who comes back after a break is a new session (and therefore a
    // new row). Without this the session id lives in localStorage forever and
    // returning visitors would patch their old row instead of being counted.
    SESSION_TIMEOUT_MS: 30 * 60 * 1000
};

// ============================================
// PREVIEW GUARD
// Local previews (localhost / 127.0.0.1 / file://) must never write to the
// live Supabase project, otherwise local test loads pollute real traffic.
// ============================================
const IS_LOCAL_PREVIEW =
    window.location.protocol === 'file:' ||
    ['localhost', '127.0.0.1', '0.0.0.0', ''].indexOf(window.location.hostname) !== -1;

const TRACKING_ENABLED = !IS_LOCAL_PREVIEW;

// ============================================
// SESSION MANAGEMENT
// ============================================
function getSessionId() {
    let session = localStorage.getItem(CONFIG.SESSION_KEY);
    const lastSeen = parseInt(localStorage.getItem(CONFIG.SESSION_SEEN_KEY) || '0', 10);
    const expired = lastSeen > 0 && (Date.now() - lastSeen) > CONFIG.SESSION_TIMEOUT_MS;

    if (!session || expired) {
        session = 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        localStorage.setItem(CONFIG.SESSION_KEY, session);
    }
    localStorage.setItem(CONFIG.SESSION_SEEN_KEY, String(Date.now()));
    return session;
}

// ============================================
// TRACKING ENGINE
// ============================================
const Tracker = {
    data: {
        sessionId: getSessionId(),
        model: 'caty',
        timestamp: new Date().toISOString(),
        pageUrl: window.location.href,
        referrer: getReferrerHost(),
        utmSource: getUtmSource(),
        userAgent: navigator.userAgent,
        deviceType: getDeviceType(),
        screenSize: `${window.innerWidth}x${window.innerHeight}`,
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        scrollDepth: 0,
        timeOnPage: 0,
        ctaClicks: 0,
        galleryViews: 0,
        fanvueClicked: false,
        location: {},
        events: []
    },

    // Whether this session already has a row in the visits table. Seeded from
    // localStorage so a reload updates the existing row instead of inserting a
    // second one for the same visitor.
    rowExists: false,

    // A single INSERT in flight at a time. Without this the 3s delayed push and
    // a fast CTA click could both POST before rowExists flips.
    insertInFlight: null,

    init() {
        this.rowExists = localStorage.getItem(CONFIG.VISIT_KEY) === this.data.sessionId;
        this.trackEvent('page_view', {});
        this.startScrollTracking();
        this.startTimeTracking();
        this.startHeartbeat();
        this.trackExit();
        this.getLocation();
    },

    trackEvent(eventType, metadata = {}) {
        const event = {
            type: eventType,
            timestamp: new Date().toISOString(),
            ...metadata
        };
        this.data.events.push(event);
        this.save();
    },

    startScrollTracking() {
        let maxScroll = 0;
        window.addEventListener('scroll', () => {
            const scrollPercent = Math.round(
                (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight * 100
            );
            if (scrollPercent > maxScroll) {
                maxScroll = scrollPercent;
                this.data.scrollDepth = maxScroll;
                if (maxScroll === 25) this.trackEvent('scroll_25', {});
                if (maxScroll === 50) this.trackEvent('scroll_50', {});
                if (maxScroll === 75) this.trackEvent('scroll_75', {});
                if (maxScroll === 100) this.trackEvent('scroll_100', {});
            }
        }, { passive: true });
    },

    startTimeTracking() {
        const start = Date.now();
        setInterval(() => {
            this.data.timeOnPage = Math.round((Date.now() - start) / 1000);
        }, 1000);
    },

    trackExit() {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                this.trackEvent('page_exit', { timeOnPage: this.data.timeOnPage });
                this.save();
                this.pushToSupabase();
            }
        });
    },

    async getLocation() {
        if (!TRACKING_ENABLED) return;
        try {
            const res = await fetch('https://ipapi.co/json/');
            const data = await res.json();
            this.data.location = {
                ip: data.ip,
                city: data.city,
                region: data.region,
                country: data.country_name,
                countryCode: data.country_code,
                isp: data.ip  // Store IP in isp field for dedup in dashboard
            };
            this.trackEvent('location_detected', this.data.location);
            this.save();
        } catch (e) {
            console.log('Location tracking unavailable');
        }
    },

    trackFanvueClick() {
        this.data.ctaClicks++;
        this.data.fanvueClicked = true;
        this.trackEvent('fanvue_click', {
            clickCount: this.data.ctaClicks,
            scrollDepth: this.data.scrollDepth,
            timeOnPage: this.data.timeOnPage
        });
        this.save();
        // Immediately push to Supabase before navigation happens
        this.pushToSupabase();
    },

    save() {
        try {
            localStorage.setItem('tracking_data', JSON.stringify(this.data));
        } catch (e) {
            console.log('Tracking save error:', e);
        }
    },

    startHeartbeat() {
        // Send first heartbeat immediately (1 second) so dashboard shows live count fast
        // Then every 30 seconds after that
        setTimeout(() => {
            this.trackEvent('heartbeat', { timeOnPage: this.data.timeOnPage });
            this.pushHeartbeat();
        }, 1000);

        setInterval(() => {
            this.trackEvent('heartbeat', { timeOnPage: this.data.timeOnPage });
            this.pushHeartbeat();
        }, 30000);
    },

    async pushHeartbeat() {
        if (!TRACKING_ENABLED) return;
        // No row for this session yet — create it rather than patching nothing.
        if (!this.rowExists) {
            await this.pushToSupabase();
            return;
        }
        await this.updateRow();
    },

    // Single source of truth for the mutable columns. Identity columns
    // (session_id / timestamp) are added only on INSERT.
    payload() {
        return {
            model: this.data.model,
            page_url: this.data.pageUrl,
            referrer: this.data.referrer,
            utm_source: this.data.utmSource,
            device_type: this.data.deviceType,
            screen_size: this.data.screenSize,
            language: this.data.language,
            timezone: this.data.timezone,
            scroll_depth: this.data.scrollDepth,
            time_on_page: this.data.timeOnPage,
            cta_clicks: this.data.ctaClicks,
            fanvue_clicked: this.data.fanvueClicked,
            location_city: this.data.location?.city || null,
            location_country: this.data.location?.country || null,
            location_country_code: this.data.location?.countryCode || null,
            location_isp: this.data.location?.isp || null,
            events: this.data.events
        };
    },

    headers() {
        return {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal'
        };
    },

    // ONE row per session. The first call INSERTs and records that in
    // localStorage; every later call (page exit, CTA click, heartbeat) PATCHes
    // that same row. Previously every call was an unconditional POST, which
    // wrote up to 7 rows for a single visit.
    async pushToSupabase() {
        if (!TRACKING_ENABLED) return;
        if (this.insertInFlight) return this.insertInFlight;
        if (this.rowExists) return this.updateRow();
        this.insertInFlight = this.insertRow().finally(() => {
            this.insertInFlight = null;
        });
        return this.insertInFlight;
    },

    async insertRow() {
        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/visits`, {
                method: 'POST',
                headers: this.headers(),
                body: JSON.stringify({
                    session_id: this.data.sessionId,
                    timestamp: this.data.timestamp,
                    ...this.payload()
                }),
                keepalive: true
            });

            if (res.ok) {
                this.rowExists = true;
                try {
                    localStorage.setItem(CONFIG.VISIT_KEY, this.data.sessionId);
                } catch (e) {
                    // Private mode / storage full — in-memory flag still works.
                }
            }
        } catch (e) {
            console.log('Supabase insert error:', e);
        }
    },

    async updateRow() {
        try {
            await fetch(`${SUPABASE_URL}/rest/v1/visits?session_id=eq.${encodeURIComponent(this.data.sessionId)}`, {
                method: 'PATCH',
                headers: this.headers(),
                body: JSON.stringify(this.payload()),
                keepalive: true
            });
        } catch (e) {
            console.log('Supabase update error:', e);
        }
    },

    getData() {
        return this.data;
    }
};

// ============================================
// UTILITY FUNCTIONS
// ============================================
function getDeviceType() {
    const ua = navigator.userAgent;
    if (/(tablet|ipad|playbook|silk)|(android(?!.*mobi))/i.test(ua)) return 'tablet';
    if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/.test(ua)) return 'mobile';
    return 'desktop';
}

function getUtmSource() {
    const params = new URLSearchParams(window.location.search);
    return params.get('utm_source') || params.get('source') || params.get('ref') || null;
}

// Store the referring host only (e.g. "ck.juicyads.com") instead of the full
// URL. JuicyAds sends 400-character getjuicy.php URLs carrying click/zone IDs;
// keeping just the host makes the table groupable and stops leaking campaign
// identifiers into a world-readable table.
function getReferrerHost() {
    const raw = document.referrer;
    if (!raw) return 'direct';
    try {
        const host = new URL(raw).hostname.replace(/^www\./, '');
        return host || 'direct';
    } catch (e) {
        return 'direct';
    }
}

// ============================================
// AGE VERIFICATION
// ============================================
function initAgeVerification() {
    const overlay = document.getElementById('age-overlay');
    const yesBtn = document.getElementById('age-yes');
    const noBtn = document.getElementById('age-no');

    if (localStorage.getItem(CONFIG.AGE_VERIFIED_KEY) === 'true') {
        overlay.classList.add('hidden');
        return;
    }

    yesBtn.addEventListener('click', () => {
        localStorage.setItem(CONFIG.AGE_VERIFIED_KEY, 'true');
        overlay.classList.add('hidden');
        Tracker.trackEvent('age_verified', {});
    });

    noBtn.addEventListener('click', () => {
        Tracker.trackEvent('age_rejected', {});
        window.location.href = 'https://google.com';
    });
}

// ============================================
// IP-BASED LOCATION
// ============================================
let visitorLocation = { city: '', country: '', countryCode: '' };

async function initLocationBadge() {
    const locationText = document.getElementById('location-text');
    const badge = document.getElementById('location-badge');
    if (!locationText || !badge) return;

    const apis = [
        'https://ipapi.co/json/',
        'https://ip-api.com/json/?fields=city,country,countryCode',
        'https://ipwho.is/'
    ];
    
    let data = null;
    
    for (const api of apis) {
        try {
            const res = await fetch(api, { mode: 'cors' });
            if (!res.ok) continue;
            const json = await res.json();
            
            if (api.includes('ipapi.co')) {
                data = { city: json.city, country: json.country_name, countryCode: json.country_code };
            } else if (api.includes('ip-api.com')) {
                data = { city: json.city, country: json.country, countryCode: json.countryCode };
            } else if (api.includes('ipwho.is')) {
                data = { city: json.city, country: json.country, countryCode: json.country_code };
            }
            
            if (data && data.country) break;
        } catch (e) {
            continue;
        }
    }
    
    if (!data) {
        data = { city: '', country: 'your area', countryCode: '' };
    }

    visitorLocation = {
        city: data.city || '',
        country: data.country || '',
        countryCode: data.countryCode || ''
    };
    
    const { city, country, countryCode } = visitorLocation;
    const restrictedCountries = ['CN', 'RU', 'IR', 'KP', 'SY', 'CU'];
    const isRestricted = restrictedCountries.includes(countryCode);
    
    if (isRestricted) {
        locationText.textContent = `⚠️ Limited availability in ${country}`;
        badge.style.color = '#ffd600';
    } else {
        const locationStr = city ? `${city}, ${country}` : country;
        locationText.textContent = `📍 ${locationStr}`;
    }
    
    badge.classList.add('visible');
    
    const tagline = document.getElementById('hero-tagline');
    if (tagline && !isRestricted && city) {
        tagline.textContent = `${city} girl ready to keep you company tonight 💦 Come talk to me`;
    } else if (tagline) {
        tagline.textContent = `Girl ready to keep you company tonight 💦 Come talk to me`;
    }


}

// ============================================
// CTA CLICK HANDLER — track, then let the browser navigate
// ============================================
function initCTAButtons() {
    const heroBtn = document.getElementById('cta-btn-hero');
    const finalBtn = document.getElementById('cta-btn-gallery');

    [heroBtn, finalBtn].forEach(btn => {
        if (!btn) return;
        btn.addEventListener('click', function() {
            // IMPORTANT: do NOT preventDefault() and do NOT window.open() from
            // a setTimeout — Safari and Chrome popup blockers silently kill
            // that, which meant a chunk of paid clicks went nowhere.
            // The anchors already carry target="_blank", so the browser
            // handles navigation natively and we just log the click next to it.
            Tracker.trackFanvueClick();
        });
    });
}

// ============================================
// SHOOTING STARS — subtle blue particles
// ============================================
function initShootingStars() {
    const canvas = document.getElementById('stars-canvas');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    let stars = [];
    let scrollSpeed = 0;
    let lastScrollY = window.scrollY;
    let scrollVelocity = 0;
    const STAR_COUNT = 60;

    function resize() {
        const hero = canvas.parentElement;
        canvas.width = hero.offsetWidth;
        canvas.height = hero.offsetHeight;
    }

    class Star {
        constructor() {
            this.reset();
        }

        reset() {
            this.x = Math.random() * canvas.width;
            this.y = Math.random() * canvas.height;
            this.size = Math.random() * 1.8 + 0.4;
            this.speedX = (Math.random() - 0.5) * 0.3;
            this.speedY = Math.random() * 0.4 + 0.1;
            this.opacity = Math.random() * 0.5 + 0.15;
            this.trail = [];
            this.trailLength = Math.floor(Math.random() * 4) + 2;
            this.hue = 210 + Math.random() * 30; // blue range
        }

        update(speedMultiplier) {
            const spd = speedMultiplier || 1;
            this.x += this.speedX * spd;
            this.y += this.speedY * spd;

            // Store trail
            this.trail.push({ x: this.x, y: this.y });
            if (this.trail.length > this.trailLength) {
                this.trail.shift();
            }

            // Reset if off screen
            if (this.y > canvas.height + 10 || this.x < -10 || this.x > canvas.width + 10) {
                this.reset();
                this.y = -5;
                this.x = Math.random() * canvas.width;
            }
        }

        draw(ctx) {
            // Draw trail
            for (let i = 0; i < this.trail.length; i++) {
                const alpha = (i / this.trail.length) * this.opacity * 0.4;
                ctx.beginPath();
                ctx.arc(this.trail[i].x, this.trail[i].y, this.size * (i / this.trail.length) * 0.6, 0, Math.PI * 2);
                ctx.fillStyle = `hsla(${this.hue}, 80%, 70%, ${alpha})`;
                ctx.fill();
            }

            // Draw star
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
            ctx.fillStyle = `hsla(${this.hue}, 80%, 80%, ${this.opacity})`;
            ctx.fill();

            // Soft glow
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.size * 2.5, 0, Math.PI * 2);
            ctx.fillStyle = `hsla(${this.hue}, 70%, 70%, ${this.opacity * 0.12})`;
            ctx.fill();
        }
    }

    function init() {
        resize();
        stars = [];
        for (let i = 0; i < STAR_COUNT; i++) {
            stars.push(new Star());
        }
    }

    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Smooth scroll velocity
        const currentScrollY = window.scrollY;
        scrollVelocity += (Math.abs(currentScrollY - lastScrollY) - scrollVelocity) * 0.1;
        scrollVelocity = Math.max(0, scrollVelocity);
        lastScrollY = currentScrollY;

        // Map scroll velocity to speed multiplier (1 = slow, 4 = fast)
        const speedMultiplier = 1 + Math.min(scrollVelocity / 50, 3);

        stars.forEach(star => {
            star.update(speedMultiplier);
            star.draw(ctx);
        });

        requestAnimationFrame(animate);
    }

    window.addEventListener('resize', resize);
    init();
    animate();
}

// ============================================
// INIT
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    Tracker.init();
    initAgeVerification();
    initLocationBadge();
    initCTAButtons();
    initShootingStars();



    // Push to Supabase after 3 seconds (initial page view data)
    setTimeout(() => Tracker.pushToSupabase(), 3000);

    console.log('🔥 Caty Landing Page loaded');
    console.log('📊 Tracking active - Session:', Tracker.data.sessionId);
});

