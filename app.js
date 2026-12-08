(function () {
  'use strict';

  var body = document.body;

  // Cal.com booking link — set this when the link is provided.
  var BOOKING_URL = 'https://cal.com/sam-sammy-p72wxp/30min';
  function bookingHref(fallback) {
    return BOOKING_URL || fallback || 'contact.html';
  }

  /* Booking modal: Cal.com opens inside the page instead of a new tab. */
  var bookingModal = document.createElement('div');
  bookingModal.className = 'booking-modal';
  bookingModal.id = 'bookingModal';
  bookingModal.setAttribute('role', 'dialog');
  bookingModal.setAttribute('aria-modal', 'true');
  bookingModal.setAttribute('aria-label', 'Book a 30-minute consultation');
  bookingModal.setAttribute('aria-hidden', 'true');
  bookingModal.innerHTML =
    '<div class="booking-modal__backdrop" data-booking-close></div>' +
    '<div class="booking-modal__dialog">' +
      '<div class="booking-modal__bar">' +
        '<span>Book a 30-minute consultation</span>' +
        '<span class="booking-modal__actions">' +
          '<a href="' + BOOKING_URL + '" data-booking-fallback target="_blank" rel="noopener noreferrer">Open full page ↗</a>' +
          '<button type="button" class="booking-modal__close" aria-label="Close booking" data-booking-close>×</button>' +
        '</span>' +
      '</div>' +
    '</div>';
  body.appendChild(bookingModal);

  /* A new iframe is created for every booking so no previous form state or
     calendar data remains in the DOM between appointments. */
  var bookingFrame = null;
  function buildBookingFrame() {
    var f = document.createElement('iframe');
    f.className = 'booking-modal__frame';
    f.title = 'Cal.com booking calendar';
    f.setAttribute('loading', 'lazy');
    f.setAttribute('allow', 'camera; microphone; fullscreen; payment');
    f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
    return f;
  }
  function openBooking() {
    /* The chat / voice panel must never sit behind the booking window. */
    if (typeof toggleChat === 'function') toggleChat(false);
    if (window.SmartAIVoiceAgent && typeof window.SmartAIVoiceAgent.close === 'function') {
      window.SmartAIVoiceAgent.close();
    }
    if (!bookingFrame || !bookingFrame.parentNode) {
      bookingFrame = buildBookingFrame();
      bookingModal.querySelector('.booking-modal__dialog').appendChild(bookingFrame);
    }
    bookingFrame.setAttribute('src', BOOKING_URL + '?embed=true&_cb=' + Date.now());
    bookingModal.classList.add('open');
    bookingModal.setAttribute('aria-hidden', 'false');
    body.classList.add('booking-open');
    bookingModal.querySelector('.booking-modal__close').focus();
  }
  function closeBooking() {
    bookingModal.classList.remove('open');
    bookingModal.setAttribute('aria-hidden', 'true');
    body.classList.remove('booking-open');
    if (bookingFrame) {
      bookingFrame.setAttribute('src', 'about:blank');
      if (bookingFrame.parentNode) bookingFrame.parentNode.removeChild(bookingFrame);
      bookingFrame = null;
    }
  }
  window.openBookingModal = openBooking;

  /* Cal.com forwards its embed events to the parent window. Close the modal
     and return home once a booking is confirmed. */
  function afterBookingSuccess() {
    closeBooking();
    var page = location.pathname.split('/').pop() || 'index.html';
    if (page === 'index.html' || page === 'mobile.html' || page === '' || page === '/') {
      window.scrollTo(0, 0);
    } else {
      window.location.href = 'index.html';
    }
  }
  window.addEventListener('message', function (e) {
    if (!e.origin || e.origin.indexOf('cal.com') === -1) return;
    var d = e.data || {};
    var type = typeof d === 'string' ? d : (d.type || '');
    if (/bookingSuccessful|bookingConfirmed|rescheduleBookingSuccessful/i.test(type)) {
      window.setTimeout(afterBookingSuccess, 900);
    } else if (type === '__closeIframe') {
      closeBooking();
    }
  });

  bookingModal.addEventListener('click', function (e) {
    if (e.target.hasAttribute && e.target.hasAttribute('data-booking-close')) closeBooking();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && bookingModal.classList.contains('open')) closeBooking();
  });

  /* Intercept booking links/buttons in the capture phase so target=_blank and
     inline handlers on the original elements cannot navigate away. */
  document.addEventListener('click', function (e) {
    if (!e.target || !e.target.closest) return;
    var link = e.target.closest('a[href]');
    if (link && link.href && link.href.indexOf('cal.com/') > -1 && !link.hasAttribute('data-booking-fallback')) {
      e.preventDefault();
      e.stopPropagation();
      openBooking();
      return;
    }
    var button = e.target.closest('button');
    /* Leave the floating FAB and AI Voice Agent controls alone. */
    if (
      button &&
      !button.hasAttribute('data-booking-close') &&
      !button.classList.contains('chat-fab') &&
      !button.closest('#vaiPanel, #vaiLauncher')
    ) {
      var label = (button.textContent || '').toLowerCase();
      var isBooking = button.hasAttribute('data-book') ||
        button.getAttribute('data-action') === 'book' ||
        (/book/.test(label) && label.indexOf('quote') === -1) ||
        button.classList.contains('subscribe');
      if (isBooking) {
        e.preventDefault();
        e.stopPropagation();
        openBooking();
      }
    }
  }, true);

  /* Pages that actually have a dedicated mobile twin. Anything not listed here
     keeps the page it was asked for — the service pages (AEO, GEO, SEO, voice,
     chat, web design, workflows) have no m- copy, and redirecting them used to
     land visitors on a 404. */
  var MOBILE_TWINS = [
    'index.html',
    'about.html',
    'case-halden.html',
    'case-lindqvist.html',
    'case-morrow.html',
    'case-northbeam.html',
    'case-okafor.html',
    'case-studies.html',
    'case-tessel.html',
    'contact.html',
    'design-system.html',
    'faq.html',
    'pricing.html',
    'services.html',
    'terms.html',
    'testimonial.html'
  ];

  function routeFor(page, mobile) {
    if (mobile) {
      if (page === 'mobile.html' || page.indexOf('m-') === 0) return null;
      if (MOBILE_TWINS.indexOf(page) === -1) return null;
      if (page === 'index.html' || page === '' || page === '/') return 'mobile.html';
      return 'm-' + page;
    }
    if (page === 'mobile.html') return 'index.html';
    if (page.indexOf('m-') === 0) return page.slice(2);
    return null;
  }

  function currentPage() {
    var page = location.pathname.split('/').pop() || 'index.html';
    // Cloudflare Pages serves .html files at extension-less paths, so
    // /mobile.html becomes /mobile. Convert those back to filenames or the
    // router would treat "mobile" as a normal page and send users to
    // m-mobile.html (a 404).
    if (page.indexOf('.') === -1) page += '.html';
    return page;
  }

  var page = currentPage();
  if (page === 'contact.html' || page === 'm-contact.html') body.classList.add('page-contact');
  var wantsMobile = window.matchMedia('(max-width: 809px)').matches;
  var route = routeFor(page, wantsMobile);
  if (route) {
    location.replace(route + location.search + location.hash);
    return;
  }
  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var mobileNow = window.matchMedia('(max-width: 809px)').matches;
      var current = currentPage();
      var next = routeFor(current, mobileNow);
      if (next) location.replace(next + location.search + location.hash);
    }, 250);
  });

  var accentSets = {
    'Warm Bronze': {
      primary: '#dd7a33',
      light: '#ffc48e',
      dark: '#170b03',
      alpha: '#dd7a3359'
    },
    Violet: {
      primary: '#6e4bff',
      light: '#c8bdff',
      dark: '#0c0821',
      alpha: '#6e4bff59'
    },
    Red: {
      primary: '#d91e3b',
      light: '#ff9dab',
      dark: '#24060b',
      alpha: '#d91e3b59'
    },
    Ion: {
      primary: '#3e5bff',
      light: '#b3beff',
      dark: '#050b26',
      alpha: '#3e5bff59'
    }
  };

  var accentButtons = Array.prototype.slice.call(
    document.querySelectorAll('[aria-label="Accent color"] button[role="radio"]')
  );

  function setAccent(name) {
    var set = accentSets[name];
    if (!set) return;
    body.style.setProperty('--token-vgxmPSQ9E', set.primary);
    body.style.setProperty('--token-xaJ9ofY8C', set.light);
    body.style.setProperty('--token-BeLuZhA_L', set.dark);
    body.style.setProperty('--token-QekgNWkRS', set.alpha);
    accentButtons.forEach(function (btn) {
      var active = btn.getAttribute('aria-label') === name;
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
      btn.style.boxShadow = active
        ? '0 0 0 2px #0C0D12, 0 0 0 3.5px rgba(255,255,255,0.92)'
        : '0 0 0 2px rgba(0,0,0,0), 0 0 0 3.5px rgba(255,255,255,0)';
    });
  }

  accentButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setAccent(btn.getAttribute('aria-label'));
    });
  });

  var toast = document.createElement('div');
  toast.className = 'toast';
  body.appendChild(toast);
  var toastTimer;
  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('show');
    }, 1800);
  }

  var copyButton = document.querySelector('[aria-label="Copy command"]');
  if (copyButton) {
    copyButton.addEventListener('click', function () {
      var command = 'handoff "qualify new leads"';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(command).catch(function () {});
      }
      showToast('Command copied');
    });
  }

  var questionRows = Array.prototype.slice.call(
    document.querySelectorAll('[data-framer-name="Question Row"]')
  );
  questionRows.forEach(function (row, index) {
    var wrapper = row.parentElement;
    var initiallyClosed = index > 0;
    if (initiallyClosed) wrapper.classList.add('faq-closed');
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.addEventListener('click', function () {
      wrapper.classList.toggle('faq-closed');
    });
    row.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        wrapper.classList.toggle('faq-closed');
      }
    });
  });

  var monthly = document.querySelector('[data-framer-name="Monthly Button"]');
  var yearly = document.querySelector('[data-framer-name="Yearly Button"]');
  var pricingWrap = document.querySelector('[data-framer-name="Pricing Table"]');
  var prices = [];
  var billingLabels = [];

  document.querySelectorAll('.framer-text').forEach(function (el) {
    if (el.children.length === 0) {
      var t = (el.textContent || '').trim();
      if (t === '$1,900' || t === '$4,200') prices.push({ el: el, original: t });
      if (t === 'per month, billed monthly') billingLabels.push(el);
    }
  });

  function setBilling(useYearly) {
    if (pricingWrap) {
      pricingWrap.classList.toggle('yearly-active', useYearly);
    }
    prices.forEach(function (item) {
      var value = item.original === '$1,900'
        ? (useYearly ? '$1,615' : '$1,900')
        : (useYearly ? '$3,570' : '$4,200');
      item.el.textContent = value;
    });
    billingLabels.forEach(function (el) {
      el.textContent = useYearly ? 'per month, billed yearly' : 'per month, billed monthly';
    });
    if (monthly && yearly) {
      monthly.style.opacity = useYearly ? '0.65' : '1';
      yearly.style.opacity = useYearly ? '1' : '0.65';
    }
  }

  if (monthly) monthly.addEventListener('click', function () { setBilling(false); });
  if (yearly) yearly.addEventListener('click', function () { setBilling(true); });

  document.querySelectorAll('[data-framer-name="Links"]').forEach(function (container) {
    if (container.querySelector('a[name="Testimonial"]')) return;
    var services = container.querySelector('a[name="Services"]');
    if (!services) return;
    var wrapper = services.parentElement;
    if (!wrapper || wrapper === container) return;
    var clone = wrapper.cloneNode(true);
    var link = clone.querySelector('a');
    if (!link) return;
    clone.setAttribute('name', 'Testimonial');
    clone.setAttribute('data-framer-name', 'Testimonial Nav');
    link.setAttribute('name', 'Testimonial');
    link.setAttribute('href', 'testimonial.html');
    link.removeAttribute('data-framer-page-link-current');
    clone.querySelectorAll('[data-framer-name="Underline"]').forEach(function (node) { node.style.display = 'none'; });
    clone.querySelectorAll('span, p').forEach(function (node) {
      if (node.children.length === 0 && node.textContent.trim().toLowerCase() === 'services') node.textContent = 'Testimonial';
    });
    container.insertBefore(clone, wrapper.nextSibling);
  });

  var menuTrigger = document.querySelector('[data-framer-name="Menu Trigger"]');

  /* Compact booking CTA beside the mobile menu button. */
  var pageName = (location.pathname || '').split('/').pop().toLowerCase();
  if (!pageName) pageName = 'index.html';
  var showMobileBook = /^(index\.html|mobile\.html|contact\.html|m-contact\.html)$/.test(pageName);
  if (menuTrigger && menuTrigger.parentNode && showMobileBook) {
    var mobileBook = document.createElement('a');
    mobileBook.className = 'mobile-book-link';
    mobileBook.href = BOOKING_URL;
    mobileBook.setAttribute('aria-label', 'Book a free consultation');
    mobileBook.textContent = 'Book Free Consultation';
    menuTrigger.parentNode.insertBefore(mobileBook, menuTrigger);
  }

  /* The header CTA carries the same wording as the pill above, on desktop and
     mobile, so the booking box always reads "Book Free Consultation". */
  Array.prototype.slice.call(document.querySelectorAll('[data-framer-name="Nav"] [data-framer-name="Book a call"] a'))
    .forEach(function (link) {
      if ((link.textContent || '').trim().toLowerCase() === 'book consultation') {
        link.innerHTML = 'Book Free<br>Consultation';
      }
    });

  var overlay = document.createElement('nav');
  overlay.className = 'mobile-nav-overlay';
  overlay.setAttribute('aria-label', 'Mobile navigation');

  var navHead = document.createElement('div');
  navHead.className = 'mobile-nav-head';
  var navBrand = document.createElement('a');
  navBrand.href = 'index.html';
  navBrand.className = 'mobile-nav-brand';
  navBrand.innerHTML = '<span class="logo-dots"><i></i><i></i><i></i></span><span class="logo-smart">smart</span><span class="logo-ai">&nbsp;ai</span>';
  var navCloseWrap = document.createElement('div');
  navCloseWrap.className = 'mobile-nav-close-wrap';
  var navCloseLabel = document.createElement('span');
  navCloseLabel.className = 'mobile-nav-close-label';
  navCloseLabel.textContent = 'Close';
  var closeBtn = document.createElement('button');
  closeBtn.className = 'mobile-nav-close';
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close menu');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', function () { closeMenu(); });
  navCloseWrap.appendChild(navCloseLabel);
  navCloseWrap.appendChild(closeBtn);
  navHead.appendChild(navBrand);
  navHead.appendChild(navCloseWrap);
  overlay.appendChild(navHead);

  var navList = document.createElement('div');
  navList.className = 'mobile-nav-list';
  var links = [
    ['Home', 'index.html'],
    ['Services', 'services.html'],
    ['About', 'about.html'],
    ['Testimonial', 'testimonial.html'],
    ['Pricing', 'pricing.html'],
    ['FAQ', 'faq.html'],
    ['Contact Us', 'contact.html']
  ];
  links.forEach(function (pair, i) {
    var a = document.createElement('a');
    a.href = pair[1];
    var index = document.createElement('span');
    index.className = 'nav-index';
    index.textContent = String(i + 1).padStart(2, '0');
    var label = document.createElement('span');
    label.className = 'nav-label';
    label.setAttribute('aria-hidden', 'true');
    pair[0].split('').forEach(function (ch) {
      var letter = document.createElement('span');
      letter.className = ch === ' ' ? 'nav-space' : 'nav-letter';
      letter.textContent = ch === ' ' ? '\u00A0' : ch;
      label.appendChild(letter);
    });
    a.setAttribute('aria-label', pair[0]);
    if (pair[0] === 'Contact Us') a.setAttribute('name', 'Contact');
    a.appendChild(index);
    a.appendChild(label);
    a.addEventListener('click', function () { closeMenu(); });
    navList.appendChild(a);
  });
  overlay.appendChild(navList);

  /* Holographic wireframe sphere behind the menu items */
  var holo = document.createElement('canvas');
  holo.className = 'mobile-nav-holo';
  holo.setAttribute('aria-hidden', 'true');
  holo.width = 300; holo.height = 300;
  overlay.insertBefore(holo, navHead);
  var hctx = holo.getContext('2d');
  if (hctx) {
    var holoAngle = 0;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function drawHolo() {
      var w = holo.width, h = holo.height, cx = w / 2, cy = h / 2, R = 118;
      hctx.clearRect(0, 0, w, h);
      hctx.strokeStyle = 'rgba(245, 245, 220, 0.19)';
      hctx.lineWidth = 0.7;
      function project(lat, lon) {
        var la = lat * Math.PI / 180, lo = lon * Math.PI / 180 + holoAngle;
        var x = Math.cos(la) * Math.sin(lo);
        var y = Math.sin(la);
        var z = Math.cos(la) * Math.cos(lo);
        var tilt = 0.32, yt = y * Math.cos(tilt) - z * Math.sin(tilt), zt = y * Math.sin(tilt) + z * Math.cos(tilt);
        var p = 3.2 / (3.2 - zt);
        return [cx + x * R * p, cy - yt * R * p];
      }
      var lat, lon, i, pt;
      for (lat = -70; lat <= 70; lat += 20) {
        hctx.beginPath();
        for (lon = 0; lon <= 360; lon += 10) {
          pt = project(lat, lon);
          if (lon === 0) hctx.moveTo(pt[0], pt[1]); else hctx.lineTo(pt[0], pt[1]);
        }
        hctx.stroke();
      }
      for (lon = 0; lon < 180; lon += 20) {
        hctx.beginPath();
        for (lat = -90; lat <= 90; lat += 6) {
          pt = project(lat, lon);
          if (lat === -90) hctx.moveTo(pt[0], pt[1]); else hctx.lineTo(pt[0], pt[1]);
        }
        hctx.stroke();
      }
      if (!reduced) { holoAngle += 0.006; window.requestAnimationFrame(drawHolo); }
    }
    drawHolo();
  }

  body.appendChild(overlay);

  function openMenu() {
    overlay.classList.add('open');
    body.classList.add('menu-open');
  }
  function closeMenu() {
    overlay.classList.remove('open');
    body.classList.remove('menu-open');
  }
  if (menuTrigger) {
    menuTrigger.addEventListener('click', function () {
      if (overlay.classList.contains('open')) closeMenu(); else openMenu();
    });
  }

  var isoStack = document.querySelector('[style*="--lwex"]');
  var hero = document.querySelector('section[data-framer-name="Hero"]');
  if (isoStack && hero) {
    hero.addEventListener('mousemove', function (e) {
      var rect = hero.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width;
      var value = Math.max(-1, Math.min(1, (x - 0.5) * 2));
      isoStack.style.setProperty('--lwex', value.toFixed(3));
    });
    hero.addEventListener('mouseleave', function () {
      isoStack.style.setProperty('--lwex', '0');
    });
  }

  var subscribeForm = document.querySelector('form');
  if (subscribeForm) {
    subscribeForm.addEventListener('submit', function (e) {
      e.preventDefault();
      showToast('Thanks — you are on the list');
      subscribeForm.reset();
    });
  }

  /* Liquid-glass motion for the four hero cards on the Services page */
  var liquidCards = Array.prototype.slice.call(document.querySelectorAll('.feature, .offer'));
  if (liquidCards.length) {
    liquidCards.forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width;
        var y = (e.clientY - r.top) / r.height;
        card.style.setProperty('--rx', ((0.5 - y) * 8).toFixed(2) + 'deg');
        card.style.setProperty('--ry', ((x - 0.5) * 10).toFixed(2) + 'deg');
        card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      });
      card.addEventListener('pointerleave', function () {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
        card.style.setProperty('--mx', '50%');
        card.style.setProperty('--my', '50%');
      });
    });
  }

  Array.prototype.slice.call(document.querySelectorAll('[data-framer-name="Footer"] [data-framer-name="Heading"]')).forEach(function (el) {
    if ((el.textContent || '').trim() === 'Services') el.style.display = 'none';
  });

  /* Lightweight chat panel and real actions for hero buttons.
     Home and Contact are the only pages with a floating button. It is a round
     icon, not a pill — the label lives in the tooltip and the aria-label.
     Every other page has no floating button at all; the chat panel is still
     reachable from in-page chat triggers. */
  var BOOK_FAB_PAGES = ['index.html', 'mobile.html', 'contact.html', 'm-contact.html'];
  var bookFab = BOOK_FAB_PAGES.indexOf(page) > -1;

  var panel = document.createElement('div');
  panel.className = 'chat-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Chat with Smart AI');
  panel.innerHTML = '<button class="chat-close" type="button" aria-label="Close chat">×</button>' +
    '<h3>Talk to Smart AI</h3>' +
    '<p>Have a project in mind? Send a message or call — a real person replies within one business day.</p>' +
    '<a href="mailto:smartaiautomatenow@gmail.com">Email smartaiautomatenow@gmail.com</a>' +
    '<a href="tel:+16477938767">Call 647-793-8767</a>' +
    '<a href="' + bookingHref('contact.html') + '" data-book>Book a consultation</a>';
  body.appendChild(panel);
  function toggleChat(open) { panel.classList.toggle('open', open); }

  if (bookFab) {
    var fab = document.createElement('button');
    fab.className = 'chat-fab';
    fab.type = 'button';
    fab.setAttribute('aria-label', 'Book a free consultation');
    fab.innerHTML = '<span class="chat-fab__label">Book Free Consultation</span>';
    body.appendChild(fab);
    fab.addEventListener('click', function () {
      openBooking();
    });
  }
  panel.querySelector('.chat-close').addEventListener('click', function () { toggleChat(false); });

  document.querySelectorAll('[data-action]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      var action = el.getAttribute('data-action');
      if (action === 'chat' || action === 'voice') {
        e.preventDefault();
        if (window.SmartAIVoiceAgent && typeof window.SmartAIVoiceAgent.open === 'function') {
          window.SmartAIVoiceAgent.open();
        } else {
          toggleChat(true);
        }
        return;
      }
      if (action === 'book') { window.location.href = bookingHref('contact.html'); }
    });
  });
  document.querySelectorAll('[data-book]').forEach(function (el) {
    el.setAttribute('href', bookingHref('contact.html'));
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener noreferrer');
  });

  /* Wordmark: "Smart AI" with the S and AI in the logo's orange gradient */
  document.querySelectorAll('[data-framer-name="Nav"] [data-framer-name="Wordmark"] p').forEach(function (el) {
    el.innerHTML = '<span class="logo-s">S</span>mart&nbsp;<span class="logo-ai">AI</span>';
  });
  document.querySelectorAll('.brand-mark, .mobile-nav-brand').forEach(function (el) {
    if (el.querySelector('.logo-smart')) {
      el.querySelector('.logo-smart').innerHTML = '<span class="logo-s">S</span>mart';
      el.querySelector('.logo-ai').textContent = '\u00A0AI';
    } else {
      el.innerHTML = '<span class="logo-s">S</span>mart&nbsp;<span class="logo-ai">AI</span>';
    }
  });

  var revealTargets = Array.prototype.slice.call(
    document.querySelectorAll('[data-reveal], [data-framer-name="Title"], [data-framer-name="Eyebrow"]')
  ).filter(function (el) {
    var style = el.getAttribute('style') || '';
    return style.indexOf('translate') === -1;
  });

  revealTargets.forEach(function (el) { el.classList.add('reveal-init'); });

  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealTargets.forEach(function (el) { observer.observe(el); });
  } else {
    revealTargets.forEach(function (el) { el.classList.add('revealed'); });
  }

  function setServiceCapsuleLabels() {
    if (page !== 'services.html' && page !== 'm-services.html') return;
    var labels = ['AI Voice Agent', 'Website Design', 'AI Automation'];
    var capsules = Array.prototype.slice.call(document.querySelectorAll('section[data-framer-name="Hero"] [data-framer-name="Capsule"]'))
      .filter(function (el) {
        var r = el.getBoundingClientRect();
        return r.width > 100 && r.height > 50;
      });
    capsules.forEach(function (el, i) {
      if (i >= labels.length) return;
      var bg = getComputedStyle(el).backgroundColor;
      var rgba = bg.replace('rgb(', 'rgba(').replace(')', ', 0.55)');
      el.style.opacity = '1';
      el.style.backgroundColor = rgba;
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.textAlign = 'center';
      el.style.padding = '8px';
      var span = document.createElement('span');
      span.className = 'service-capsule-label';
      span.textContent = labels[i];
      el.appendChild(span);
    });
  }

  setServiceCapsuleLabels();

  function setHeroLogoPills() {
    if (page !== 'index.html' && page !== 'mobile.html') return;

    var intro = document.querySelector('section[data-framer-name="Hero"] [data-framer-name="Intro"]');
    if (intro) intro.style.display = 'none';

    var wrap = document.querySelector('section[data-framer-name="Hero"] [data-framer-name="Button Primary"]');
    var source = wrap && wrap.querySelector('a[name="Button Primary"]');
    if (!wrap || !source) return;

    var names = ['AI Voice Agent', 'Professional Websites', 'AI Automation'];
    wrap.innerHTML = '';
    wrap.classList.add('hero-logo-pills');

    names.forEach(function (name) {
      var pill = source.cloneNode(true);
      pill.removeAttribute('href');
      pill.removeAttribute('name');
      pill.setAttribute('role', 'presentation');
      pill.style.pointerEvents = 'none';
      pill.style.transform = 'none';
      pill.querySelectorAll('span').forEach(function (node) {
        if (node.children.length === 0 && node.textContent.trim() === 'GEO') node.textContent = name;
      });
      wrap.appendChild(pill);
    });
  }

  setHeroLogoPills();

  function setHeroMarquee() {
    var phraseParts = [
      '<span class="hero-marquee__muted">Free AI Voice Agent trial for a week</span>',
      '<span class="hero-marquee__dot"> · </span>',
      '<span class="hero-marquee__strong">Professional Website Design with SEO</span>',
      '<span class="hero-marquee__dot"> · </span>',
      '<span class="hero-marquee__accent">AI Automation</span>'
    ].join('');
    var item = '<span class="hero-marquee__item">' + phraseParts + '</span>';

    document.querySelectorAll('[data-framer-name="HandoffChip"] .ssr-variant > div').forEach(function (chip) {
      chip.innerHTML = '<div class="hero-marquee"><div class="hero-marquee__track">' + item + item + '</div></div>';
      chip.style.setProperty('width', '100%', 'important');
      chip.style.setProperty('max-width', '620px', 'important');
      chip.style.setProperty('overflow', 'hidden', 'important');
    });
  }

  setHeroMarquee();

  function alignHandoff() {
    if (window.matchMedia('(max-width: 809px)').matches) return;
    var handoff = document.querySelector('section[data-framer-name="Hero"] [data-framer-name="Handoff"]');
    var dock = document.querySelector('[data-framer-name="Demo Dock"]') || document.querySelector('[aria-label="Accent color"]');
    if (!handoff || !dock) return;
    handoff.style.setProperty('--handoff-shift', '0px');
    var hr = handoff.getBoundingClientRect();
    var dr = dock.getBoundingClientRect();
    var delta = Math.round((dr.top + dr.height / 2) - (hr.top + hr.height / 2));
    handoff.style.setProperty('--handoff-shift', delta + 'px');
  }

  alignHandoff();
  window.addEventListener('load', alignHandoff);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(alignHandoff);
  var alignTimer;
  window.addEventListener('resize', function () {
    clearTimeout(alignTimer);
    alignTimer = setTimeout(alignHandoff, 120);
  });

  function replayHeroHeading(el) {
    var lines = Array.prototype.slice.call(el.querySelectorAll('.hero-line'));
    el.style.animation = 'none';
    lines.forEach(function (line) { line.style.animation = 'none'; });
    void el.offsetWidth;
    el.style.animation = '';
    lines.forEach(function (line) { line.style.animation = ''; });
  }

  if ('IntersectionObserver' in window) {
    var heroHeadings = Array.prototype.slice.call(document.querySelectorAll('section[data-framer-name="Hero"] h1'));
    var heroHeadingObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) replayHeroHeading(entry.target);
      });
    }, { threshold: 0.2 });
    heroHeadings.forEach(function (el) { heroHeadingObserver.observe(el); });
  }
  /* Visible hero actions: the original links were buried in the 3D card stack. */
  var heroContent = document.querySelector('[data-framer-name="Hero Content"]');
  if (heroContent && !document.querySelector('.hero-actions')) {
    var heroActions = document.createElement('div');
    heroActions.className = 'hero-actions';
    heroActions.innerHTML =
      '<a class="hero-actions__primary" href="' + BOOKING_URL + '">Get Started →</a>' +
      '<a class="hero-actions__secondary" href="services.html">View Services ↓</a>';
    heroContent.appendChild(heroActions);
  }

  /* Orange hero pills point at their matching service pages. */
  var pillTargets = {
    'AI Voice Agent': 'ai-voice-agents.html',
    'Professional Websites': 'website-design.html',
    'AI Automation': 'services.html'
  };
  Array.prototype.slice.call(document.querySelectorAll('[data-framer-name="Hero"] .framer-1qu4xuw')).forEach(function (pill) {
    var label = (pill.textContent || '').trim();
    Object.keys(pillTargets).forEach(function (key) {
      if (label.indexOf(key) === 0) {
        pill.setAttribute('role', 'link');
        pill.setAttribute('tabindex', '0');
        function follow() { window.location.href = pillTargets[key]; }
        pill.addEventListener('click', follow);
        pill.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); follow(); }
        });
      }
    });
  });

  /* "Launch Agent" opens the live AI Voice Agent (falls back to chat panel). */
  Array.prototype.slice.call(document.querySelectorAll('[data-framer-name="Hero"] span, [data-framer-name="Hero"] p')).forEach(function (el) {
    if (el.children.length === 0 && (el.textContent || '').trim().indexOf('Launch Agent') === 0) {
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.style.cursor = 'pointer';
      function launch() {
        if (window.SmartAIVoiceAgent && typeof window.SmartAIVoiceAgent.open === 'function') {
          window.SmartAIVoiceAgent.open();
        } else if (typeof toggleChat === 'function') {
          toggleChat(true);
        }
      }
      el.addEventListener('click', launch);
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); }
      });
    }
  });

  /* Ctrl+K / Cmd+K quick-action palette. */
  var palette = document.createElement('div');
  palette.className = 'cmd-palette';
  palette.id = 'cmdPalette';
  palette.setAttribute('role', 'dialog');
  palette.setAttribute('aria-label', 'Quick actions');
  palette.innerHTML =
    '<div class="cmd-palette__backdrop" data-cmd-close></div>' +
    '<div class="cmd-palette__box">' +
      '<div class="cmd-palette__input-wrap"><span>⌘K</span><input type="text" class="cmd-palette__input" placeholder="Search pages or actions…" aria-label="Search quick actions"></div>' +
      '<div class="cmd-palette__list">' +
        '<a href="index.html">Home</a>' +
        '<a href="services.html">Services</a>' +
        '<a href="website-design.html">Website design</a>' +
        '<a href="ai-voice-agents.html">AI voice agents</a>' +
        '<a href="ai-chat-agents.html">AI chat agents</a>' +
        '<a href="seo-services.html">SEO services</a>' +
        '<a href="aeo-services.html">AEO services</a>' +
        '<a href="geo-services.html">GEO services</a>' +
        '<a href="pricing.html">Pricing</a>' +
        '<a href="faq.html">FAQ</a>' +
        '<a href="contact.html">Contact</a>' +
        '<a href="#voice-agent" data-open-voice>Talk to AI Voice Agent</a>' +
        '<a href="' + BOOKING_URL + '">Book a free consultation</a>' +
      '</div>' +
    '</div>';
  body.appendChild(palette);
  function togglePalette(open) {
    palette.classList.toggle('open', open);
    if (open) {
      var input = palette.querySelector('.cmd-palette__input');
      input.value = '';
      Array.prototype.slice.call(palette.querySelectorAll('.cmd-palette__list a')).forEach(function (a) { a.style.display = ''; });
      input.focus();
    }
  }
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      togglePalette(!palette.classList.contains('open'));
    } else if (e.key === 'Escape' && palette.classList.contains('open')) {
      togglePalette(false);
    }
  });
  palette.addEventListener('click', function (e) {
    if (e.target.hasAttribute && e.target.hasAttribute('data-cmd-close')) togglePalette(false);
    var voiceLink = e.target.closest && e.target.closest('[data-open-voice]');
    if (voiceLink) {
      e.preventDefault();
      togglePalette(false);
      if (window.SmartAIVoiceAgent && typeof window.SmartAIVoiceAgent.open === 'function') {
        window.SmartAIVoiceAgent.open();
      }
      return;
    }
    if (e.target.closest && e.target.closest('a')) togglePalette(false);
  });
  palette.querySelector('.cmd-palette__input').addEventListener('input', function (e) {
    var q = (e.target.value || '').toLowerCase();
    Array.prototype.slice.call(palette.querySelectorAll('.cmd-palette__list a')).forEach(function (a) {
      a.style.display = (a.textContent || '').toLowerCase().indexOf(q) > -1 ? '' : 'none';
    });
  });

  /* Load Smart AI Voice Agent assets on every page */
  if (!document.querySelector('link[href*="voice-agent.css"]')) {
    var vaCss = document.createElement('link');
    vaCss.rel = 'stylesheet';
    vaCss.href = 'voice-agent.css';
    document.head.appendChild(vaCss);
  }
  if (!document.querySelector('script[src*="voice-agent.js"]')) {
    var vaJs = document.createElement('script');
    vaJs.src = 'voice-agent.js';
    vaJs.defer = true;
    document.body.appendChild(vaJs);
  }
})();
