(function () {
  'use strict';

  var root = document.querySelector('.sectional-testimonial');
  if (!root) return;

  var details = root.querySelector('.sectional-details');
  var quoteWrap = root.querySelector('.sectional-quote');
  var counter = details && details.firstElementChild;
  var identity = details && details.children[1];
  var services = root.querySelector('.sectional-services');
  var portrait = root.querySelector('.sectional-portrait img');
  var live = root.querySelector('blockquote[aria-live]');
  var hiddenQuotes = Array.prototype.slice.call(root.querySelectorAll('blockquote[aria-hidden="true"]'));
  if (!counter || !identity || !services || !live || !hiddenQuotes.length) return;

  var slides = [
    { name: 'Alex Morgan', role: 'Co-founder, Veyra®', services: 'Brand strategy, visual identity & website', image: 'testimonial.jpg' },
    { name: 'Jordan Lee', role: 'Founder, Northbeam', services: 'AI automation & workflow design', image: 'testimonial-2.jpg' },
    { name: 'Priya Shah', role: 'Head of Operations, Smart AI', services: 'Web design & AI search', image: 'testimonial-3.jpg' }
  ];

  var index = 0;

  function textOf(blockquote) {
    return (blockquote.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function render() {
    var slide = slides[index];
    counter.textContent = '(' + String(index + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0') + ')';
    if (identity.children[0]) {
      var words = slide.name.split(' ');
      var last = words.pop();
      identity.children[0].textContent = '';
      if (words.length) identity.children[0].appendChild(document.createTextNode(words.join(' ') + ' '));
      var accent = document.createElement('span');
      accent.className = 'logo-ai';
      accent.textContent = last;
      identity.children[0].appendChild(accent);
    }
    if (identity.children[1]) identity.children[1].textContent = slide.role;
    services.textContent = slide.services;
    if (portrait) {
      portrait.src = slide.image;
      portrait.alt = slide.name;
    }
    live.innerHTML = '<span style="display:inline-block; padding-bottom:0.09em; margin-bottom:-0.09em;">' + textOf(hiddenQuotes[index % hiddenQuotes.length]) + '</span>';
  }

  var AUTO_ADVANCE_MS = 10000;
  var timer = null;

  function goTo(delta) {
    index = (index + delta + slides.length) % slides.length;
    render();
  }

  function startAuto() {
    if (timer) window.clearInterval(timer);
    timer = window.setInterval(function () {
      goTo(1);
    }, AUTO_ADVANCE_MS);
  }

  function stopAuto() {
    if (timer) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  var prev = root.querySelector('[aria-label="Previous testimonial"]');
  var next = root.querySelector('[aria-label="Next testimonial"]');
  if (prev) prev.addEventListener('click', function () {
    goTo(-1);
    startAuto();
  });
  if (next) next.addEventListener('click', function () {
    goTo(1);
    startAuto();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopAuto();
    } else {
      startAuto();
    }
  });

  render();
  startAuto();
})();
