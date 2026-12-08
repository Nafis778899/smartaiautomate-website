/**
 * Smart AI Interactive Voice Agent Widget
 * - Two-way browser voice (Web Speech Recognition + Natural TTS / Optional Neural TTS)
 * - Real-time mic audio visualizer
 * - Answers any question about Smart AI (smartaiautomate.com)
 * - Checks live Cal.com availability & creates real bookings via /api/agent, /api/availability, /api/book
 */
(function () {
  'use strict';

  if (window.__smartAIVoiceAgentLoaded) return;
  window.__smartAIVoiceAgentLoaded = true;

  var CAL_BOOKING_URL = 'https://cal.com/sam-sammy-p72wxp/30min';
  var userTimeZone = 'America/Toronto';
  try {
    userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto';
  } catch (e) {}

  var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var hasSpeechRec = Boolean(SpeechRecognition);
  var hasSpeechSynth = typeof window.speechSynthesis !== 'undefined';

  var state = {
    open: false,
    status: 'idle', // idle | listening | thinking | speaking
    muted: false,
    handsFree: true,
    ttsProvider: 'browser',
    history: [],
    bookingState: {
      active: false,
      mode: 'book',
      selectedSlot: null,
      targetBooking: null,
      bookings: [],
      name: '',
      email: '',
      notes: '',
      needsField: null,
    },
    recognition: null,
    audioCtx: null,
    micStream: null,
    rafId: null,
    currentAudio: null,
    interimEl: null,
    greeted: false,
  };

  // Detect whether the page already has the bottom-right Book Free Consultation FAB
  function hasExistingFab() {
    return Boolean(document.querySelector('.chat-fab'));
  }

  function svgIcon(name) {
    if (name === 'mic') {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';
    }
    if (name === 'stop') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
    }
    if (name === 'volume') {
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    }
    if (name === 'mute') {
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
    }
    if (name === 'reset') {
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
    }
    if (name === 'close') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    }
    return '';
  }

  // Build Launcher Button
  var launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.id = 'vaiLauncher';
  launcher.className = 'vai-launcher' + (hasExistingFab() ? ' vai-launcher--offset' : '');
  launcher.setAttribute('aria-label', 'Talk to Smart AI Voice Agent');
  launcher.innerHTML =
    '<span class="vai-launcher__orb">' + svgIcon('mic') + '</span>' +
    '<span class="vai-launcher__text">' +
      '<span class="vai-launcher__title">AI Voice Agent</span>' +
      '<span class="vai-launcher__sub">Ask &amp; Book Live</span>' +
    '</span>';
  document.body.appendChild(launcher);

  // Build Voice Agent Panel
  var panel = document.createElement('section');
  panel.id = 'vaiPanel';
  panel.className = 'vai-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Smart AI Voice Agent');
  panel.setAttribute('aria-hidden', 'true');
  panel.setAttribute('data-state', 'idle');
  panel.innerHTML =
    '<div class="vai-head">' +
      '<div class="vai-head__brand">' +
        '<span class="vai-head__dot" aria-hidden="true"></span>' +
        '<div>' +
          '<h3 class="vai-head__title">Smart AI Voice Agent</h3>' +
          '<div class="vai-head__meta">Live Q&amp;A &middot; Cal.com Booking</div>' +
        '</div>' +
      '</div>' +
      '<div class="vai-head__actions">' +
        '<button type="button" class="vai-icon-btn" id="vaiMuteBtn" aria-label="Toggle voice audio" title="Mute / Unmute voice">' + svgIcon('volume') + '</button>' +
        '<button type="button" class="vai-icon-btn" id="vaiResetBtn" aria-label="Reset conversation" title="Start new conversation">' + svgIcon('reset') + '</button>' +
        '<button type="button" class="vai-icon-btn" id="vaiCloseBtn" aria-label="Close voice agent" title="Close">' + svgIcon('close') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="vai-stage">' +
      '<button type="button" class="vai-orb-btn" id="vaiOrbBtn" aria-label="Start or stop speaking">' +
        '<span class="vai-orb-btn__ring" aria-hidden="true"></span>' +
        '<span id="vaiOrbIcon">' + svgIcon('mic') + '</span>' +
      '</button>' +
      '<div class="vai-stage__info">' +
        '<div class="vai-stage__status" id="vaiStatusTitle">Tap the orb to talk</div>' +
        '<div class="vai-stage__hint" id="vaiStatusHint">Ask about websites, AI voice agents, SEO/AEO/GEO, or book a 30-min call.</div>' +
      '</div>' +
      '<div class="vai-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>' +
    '</div>' +
    '<div class="vai-messages" id="vaiMessages" aria-live="polite"></div>' +
    '<div class="vai-foot">' +
      '<form class="vai-compose" id="vaiForm">' +
        '<button type="button" class="vai-mic-btn" id="vaiMicBtn" aria-label="Speak with microphone" title="Speak">' + svgIcon('mic') + '</button>' +
        '<input type="text" class="vai-input" id="vaiInput" placeholder="Speak or type a question…" autocomplete="off" />' +
        '<button type="submit" class="vai-send-btn">Send</button>' +
      '</form>' +
      '<div class="vai-foot__meta">' +
        '<label class="vai-toggle"><input type="checkbox" id="vaiHandsFree" checked /> Hands-free voice</label>' +
        '<button type="button" class="vai-cal-link" id="vaiOpenCal">Open Cal.com calendar ↗</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(panel);

  var messagesEl = panel.querySelector('#vaiMessages');
  var orbBtn = panel.querySelector('#vaiOrbBtn');
  var orbIcon = panel.querySelector('#vaiOrbIcon');
  var statusTitle = panel.querySelector('#vaiStatusTitle');
  var statusHint = panel.querySelector('#vaiStatusHint');
  var micBtn = panel.querySelector('#vaiMicBtn');
  var muteBtn = panel.querySelector('#vaiMuteBtn');
  var resetBtn = panel.querySelector('#vaiResetBtn');
  var closeBtn = panel.querySelector('#vaiCloseBtn');
  var formEl = panel.querySelector('#vaiForm');
  var inputEl = panel.querySelector('#vaiInput');
  var handsFreeEl = panel.querySelector('#vaiHandsFree');
  var openCalBtn = panel.querySelector('#vaiOpenCal');

  // Check backend health once to know if neural TTS is configured
  fetch('/api/health')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (d && d.ttsProvider) state.ttsProvider = d.ttsProvider;
    })
    .catch(function () {});

  function setStatus(next, title, hint) {
    state.status = next;
    panel.setAttribute('data-state', next);
    micBtn.classList.toggle('is-listening', next === 'listening');
    orbIcon.innerHTML = next === 'listening' ? svgIcon('stop') : svgIcon('mic');

    if (title) statusTitle.textContent = title;
    else if (next === 'listening') statusTitle.textContent = 'Listening…';
    else if (next === 'thinking') statusTitle.textContent = 'Checking Smart AI…';
    else if (next === 'speaking') statusTitle.textContent = 'Smart AI is speaking';
    else statusTitle.textContent = hasSpeechRec ? 'Tap the orb to talk' : 'Ask Smart AI below';

    if (hint) statusHint.textContent = hint;
    else if (next === 'listening') statusHint.textContent = 'Speak naturally — tap the orb anytime to stop.';
    else if (next === 'thinking') statusHint.textContent = 'Fetching live answers & calendar availability…';
    else if (next === 'speaking') statusHint.textContent = 'Tap the orb to interrupt and speak.';
    else statusHint.textContent = hasSpeechRec
      ? 'Ask about services, pricing, or say "Book an appointment".'
      : 'Type a question or book a live Cal.com consultation below.';
  }

  function scrollBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
    window.requestAnimationFrame(function () {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function addMessage(role, text, extraClass) {
    var div = document.createElement('div');
    div.className = 'vai-msg ' + (role === 'user' ? 'vai-msg--user' : 'vai-msg--ai') + (extraClass ? ' ' + extraClass : '');
    div.textContent = text;
    messagesEl.appendChild(div);
    scrollBottom();
    return div;
  }

  function addQuickChips() {
    var wrap = document.createElement('div');
    wrap.className = 'vai-chips';
    var prompts = [
      'What services do you offer?',
      'How much does a website cost?',
      'Book a 30-min consultation',
      'Cancel or reschedule',
    ];
    prompts.forEach(function (label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vai-chip';
      btn.textContent = label;
      btn.addEventListener('click', function () {
        sendUserMessage(label);
      });
      wrap.appendChild(btn);
    });
    messagesEl.appendChild(wrap);
    scrollBottom();
  }

  function renderAvailabilityCard(availability, focusDateKey, modeLabel) {
    if (!availability || !availability.days || !availability.days.length) return;

    var card = document.createElement('div');
    card.className = 'vai-card';

    var head = document.createElement('div');
    head.className = 'vai-card__head';
    head.innerHTML =
      '<span class="vai-card__title">' + escapeHtml(modeLabel || 'Live Cal.com Availability (30 min)') + '</span>' +
      '<span class="vai-card__tz">' + escapeHtml(availability.timeZone || userTimeZone) + '</span>';
    card.appendChild(head);

    var tabs = document.createElement('div');
    tabs.className = 'vai-day-tabs';
    var grid = document.createElement('div');
    grid.className = 'vai-slot-grid';

    var activeIdx = 0;
    if (focusDateKey) {
      var foundIdx = availability.days.findIndex(function (d) { return d.dateKey === focusDateKey; });
      if (foundIdx >= 0) activeIdx = foundIdx;
    }

    function renderDay(idx) {
      activeIdx = idx;
      Array.prototype.slice.call(tabs.children).forEach(function (el, i) {
        el.classList.toggle('is-active', i === idx);
      });
      grid.innerHTML = '';
      var day = availability.days[idx];
      if (!day) return;
      day.slots.forEach(function (slot) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'vai-slot-btn';
        b.textContent = slot.timeLabel;
        b.addEventListener('click', function () {
          selectSlotDirectly(slot);
        });
        grid.appendChild(b);
      });
    }

    availability.days.slice(0, 6).forEach(function (day, i) {
      var t = document.createElement('button');
      t.type = 'button';
      t.className = 'vai-day-tab' + (i === activeIdx ? ' is-active' : '');
      t.textContent = day.dayLabel;
      t.addEventListener('click', function () { renderDay(i); });
      tabs.appendChild(t);
    });

    card.appendChild(tabs);
    card.appendChild(grid);
    messagesEl.appendChild(card);
    renderDay(activeIdx);
    scrollBottom();
  }

  function selectSlotDirectly(slot) {
    // If we are in reschedule mode with a target booking, reschedule directly!
    if (state.bookingState.mode === 'reschedule' && state.bookingState.targetBooking) {
      performReschedule(state.bookingState.targetBooking, slot);
      return;
    }

    state.bookingState.active = true;
    state.bookingState.mode = 'book';
    state.bookingState.selectedSlot = slot;
    addMessage('user', 'Selected ' + slot.fullLabel);
    state.history.push({ role: 'user', content: 'I would like to book ' + slot.fullLabel + ' (' + slot.iso + ')' });

    if (state.bookingState.name && state.bookingState.email) {
      renderAttendeeFormCard(slot);
      var msg = 'Got it — ' + slot.fullLabel + '. Confirm your details below or say "yes, book it" to lock in your appointment.';
      addMessage('ai', msg);
      speakText(msg);
    } else {
      state.bookingState.needsField = state.bookingState.name ? 'email' : 'name';
      var prompt = 'Awesome — I have ' + slot.fullLabel + ' ready for your free 30-minute consultation. Please tell me your name and email, or fill them in right below to confirm.';
      addMessage('ai', prompt);
      renderAttendeeFormCard(slot);
      speakText(prompt);
    }
  }

  function renderLookupFormCard() {
    var prev = messagesEl.querySelector('.vai-card--lookup');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

    var card = document.createElement('div');
    card.className = 'vai-card vai-card--lookup';
    var form = document.createElement('form');
    form.className = 'vai-form';
    form.innerHTML =
      '<div class="vai-card__head"><span class="vai-card__title">Find Your Appointment</span><span class="vai-card__tz">Cal.com</span></div>' +
      '<input type="email" name="email" placeholder="Email used when booking *" required value="' + escapeAttr(state.bookingState.email || '') + '" />' +
      '<button type="submit" class="vai-form__submit">Find Booking</button>';

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var emailVal = form.elements.email.value.trim();
      if (!emailVal) return;
      if (card.parentNode) card.parentNode.removeChild(card);
      sendUserMessage(emailVal);
    });

    card.appendChild(form);
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function renderBookingsManageCard(bookings) {
    if (!Array.isArray(bookings) || !bookings.length) return;
    var prev = messagesEl.querySelector('.vai-card--manage');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

    var card = document.createElement('div');
    card.className = 'vai-card vai-card--manage';
    var head = document.createElement('div');
    head.className = 'vai-card__head';
    head.innerHTML =
      '<span class="vai-card__title">Your Upcoming Appointments</span>' +
      '<span class="vai-card__tz">' + escapeHtml(userTimeZone) + '</span>';
    card.appendChild(head);

    bookings.forEach(function (bk, idx) {
      var item = document.createElement('div');
      item.className = 'vai-booking-item';
      var prefix = bookings.length > 1 ? '#' + (idx + 1) + ' · ' : '';
      item.innerHTML =
        '<div class="vai-booking-item__title">' + escapeHtml(prefix + (bk.title || '30-Minute Consultation')) + '</div>' +
        '<div class="vai-booking-item__meta">' + escapeHtml(bk.fullLabel) + '</div>' +
        '<div class="vai-booking-item__actions">' +
          '<button type="button" class="vai-btn-secondary">Reschedule</button>' +
          '<button type="button" class="vai-btn-danger">Cancel Appointment</button>' +
        '</div>';

      var reschedBtn = item.querySelector('.vai-btn-secondary');
      var cancelBtn = item.querySelector('.vai-btn-danger');

      reschedBtn.addEventListener('click', function () {
        state.bookingState.active = true;
        state.bookingState.mode = 'reschedule';
        state.bookingState.targetBooking = bk;
        state.bookingState.email = state.bookingState.email || bk.attendeeEmail;
        reschedBtn.disabled = true;
        reschedBtn.textContent = 'Loading slots…';
        stopSpeaking();
        setStatus('thinking', 'Checking open times…', 'Loading live Cal.com availability…');

        fetch('/api/availability?days=6&timeZone=' + encodeURIComponent(userTimeZone))
          .then(function (r) { return r.json(); })
          .then(function (avail) {
            reschedBtn.disabled = false;
            reschedBtn.textContent = 'Reschedule';
            if (avail && avail.ok && avail.days && avail.days.length) {
              var msg = 'Select a new open time below (or say the day and time) to reschedule your ' + bk.fullLabel + ' meeting.';
              addMessage('ai', msg);
              renderAvailabilityCard(avail, null, 'Pick New Time to Reschedule');
              speakText(msg);
            } else {
              addMessage('ai', 'Could not load open slots right now. Please try again or use your Cal.com manage link.');
              setStatus('idle');
            }
          })
          .catch(function () {
            reschedBtn.disabled = false;
            reschedBtn.textContent = 'Reschedule';
            addMessage('ai', 'Network issue loading open slots.');
            setStatus('idle');
          });
      });

      cancelBtn.addEventListener('click', function () {
        cancelBtn.disabled = true;
        reschedBtn.disabled = true;
        cancelBtn.textContent = 'Cancelling…';
        stopSpeaking();
        setStatus('thinking', 'Cancelling appointment…', 'Updating Cal.com…');

        fetch('/api/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingUid: bk.uid,
            email: state.bookingState.email || bk.attendeeEmail,
            reason: 'Cancelled via Smart AI Website Voice Agent',
            timeZone: userTimeZone,
          }),
        })
          .then(function (r) { return r.json(); })
          .then(function (data) {
            if (data && data.ok && data.cancelledBooking) {
              if (card.parentNode) card.parentNode.removeChild(card);
              state.bookingState = {
                active: false,
                mode: 'book',
                selectedSlot: null,
                targetBooking: null,
                bookings: [],
                name: '',
                email: '',
                notes: '',
                needsField: null,
              };
              renderCancelledCard(data.cancelledBooking);
              var msg = 'Your appointment for ' + data.cancelledBooking.fullLabel + ' has been cancelled on Cal.com.';
              addMessage('ai', msg);
              state.history.push({ role: 'assistant', content: msg });
              speakText(msg);
            } else {
              cancelBtn.disabled = false;
              reschedBtn.disabled = false;
              cancelBtn.textContent = 'Cancel Appointment';
              addMessage('ai', 'Could not cancel booking: ' + ((data && data.error) || 'Unknown error'));
              setStatus('idle');
            }
          })
          .catch(function () {
            cancelBtn.disabled = false;
            reschedBtn.disabled = false;
            cancelBtn.textContent = 'Cancel Appointment';
            addMessage('ai', 'Network issue while cancelling booking.');
            setStatus('idle');
          });
      });

      card.appendChild(item);
    });

    messagesEl.appendChild(card);
    scrollBottom();
  }

  function performReschedule(targetBooking, newSlot) {
    stopSpeaking();
    addMessage('user', 'Reschedule to ' + newSlot.fullLabel);
    setStatus('thinking', 'Rescheduling on Cal.com…', 'Moving your appointment to ' + newSlot.fullLabel + '…');

    fetch('/api/reschedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingUid: targetBooking.uid,
        email: state.bookingState.email || targetBooking.attendeeEmail,
        start: newSlot.iso,
        reason: 'Rescheduled via Smart AI Website Voice Agent',
        timeZone: userTimeZone,
      }),
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data && data.ok && data.booking) {
          state.bookingState = {
            active: false,
            mode: 'book',
            selectedSlot: null,
            targetBooking: null,
            bookings: [],
            name: '',
            email: '',
            notes: '',
            needsField: null,
          };
          renderConfirmedBookingCard(data.booking, '✓ Appointment Rescheduled');
          var msg = 'Your consultation has been rescheduled to ' + data.booking.fullLabel + '. An updated invite has been sent to ' + data.booking.attendeeEmail + '.';
          addMessage('ai', msg);
          state.history.push({ role: 'assistant', content: msg });
          speakText(msg);
        } else {
          var err = (data && data.error) ? data.error : 'Could not reschedule to that time.';
          addMessage('ai', 'Could not reschedule: ' + err);
          speakText('I could not reschedule to that time. ' + err);
        }
      })
      .catch(function () {
        addMessage('ai', 'Network issue while rescheduling.');
        setStatus('idle');
      });
  }

  function renderCancelledCard(booking) {
    var card = document.createElement('div');
    card.className = 'vai-cancel-card';
    card.innerHTML =
      '<div class="vai-cancel-card__badge">✕ Appointment Cancelled</div>' +
      '<div class="vai-confirm-card__row"><strong>' + escapeHtml(booking.title || '30-Minute Consultation') + '</strong></div>' +
      '<div class="vai-confirm-card__row">Original time: ' + escapeHtml(booking.fullLabel) + '</div>' +
      (booking.uid ? '<div class="vai-confirm-card__row">Booking ID: <code>' + escapeHtml(booking.uid) + '</code></div>' : '');
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function renderAttendeeFormCard(slot) {
    // Remove previous unfinished attendee form so there's only one active form
    var prev = messagesEl.querySelector('.vai-card--form');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

    var card = document.createElement('div');
    card.className = 'vai-card vai-card--form';

    var form = document.createElement('form');
    form.className = 'vai-form';
    form.innerHTML =
      '<div class="vai-card__head"><span class="vai-card__title">Confirm Appointment</span><span class="vai-card__tz">Cal.com</span></div>' +
      (slot ? '<div class="vai-form__slot-pill">Selected: ' + escapeHtml(slot.fullLabel) + ' (' + escapeHtml(userTimeZone) + ')</div>' : '') +
      '<input type="text" name="name" placeholder="Full Name *" required value="' + escapeAttr(state.bookingState.name || '') + '" />' +
      '<input type="email" name="email" placeholder="Email Address *" required value="' + escapeAttr(state.bookingState.email || '') + '" />' +
      '<input type="text" name="notes" placeholder="What would you like to discuss? (optional)" value="' + escapeAttr(state.bookingState.notes || '') + '" />' +
      '<button type="submit" class="vai-form__submit">Confirm &amp; Book on Cal.com</button>';

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var chosenSlot = state.bookingState.selectedSlot || slot;
      if (!chosenSlot) {
        addMessage('ai', 'Please select an available date and time first.');
        return;
      }
      var nameVal = form.elements.name.value.trim();
      var emailVal = form.elements.email.value.trim();
      var notesVal = form.elements.notes.value.trim();
      if (!nameVal || !emailVal) return;

      state.bookingState.name = nameVal;
      state.bookingState.email = emailVal;
      state.bookingState.notes = notesVal;

      var submitBtn = form.querySelector('.vai-form__submit');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Booking on Cal.com…';
      stopSpeaking();
      setStatus('thinking', 'Booking on Cal.com…', 'Confirming your 30-minute consultation…');

      fetch('/api/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start: chosenSlot.iso,
          name: nameVal,
          email: emailVal,
          notes: notesVal || 'Booked via Smart AI Voice Agent',
          timeZone: userTimeZone,
        }),
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (data && data.ok && data.booking) {
            if (card.parentNode) card.parentNode.removeChild(card);
            state.bookingState = {
      active: false,
      mode: 'book',
      selectedSlot: null,
      targetBooking: null,
      bookings: [],
      name: '',
      email: '',
      notes: '',
      needsField: null,
    };
            renderConfirmedBookingCard(data.booking);
            var doneText = 'You are all set, ' + data.booking.attendeeName + '! Your free 30-minute consultation is confirmed for ' + data.booking.fullLabel + '. A calendar invite has been emailed to ' + data.booking.attendeeEmail + '.';
            addMessage('ai', doneText);
            state.history.push({ role: 'assistant', content: doneText });
            speakText(doneText);
          } else {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Confirm & Book on Cal.com';
            var errText = (data && data.error) ? data.error : 'That slot could not be booked. Please try another time.';
            addMessage('ai', 'Could not complete booking: ' + errText);
            speakText('I could not complete that booking. ' + errText);
          }
        })
        .catch(function () {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Confirm & Book on Cal.com';
          addMessage('ai', 'Network issue while booking. You can try again or open the Cal.com calendar below.');
          setStatus('idle');
        });
    });

    card.appendChild(form);
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function renderConfirmedBookingCard(booking, badgeTitle) {
    var card = document.createElement('div');
    card.className = 'vai-confirm-card';
    card.innerHTML =
      '<div class="vai-confirm-card__badge">' + escapeHtml(badgeTitle || '✓ Appointment Confirmed') + '</div>' +
      '<div class="vai-confirm-card__row"><strong>' + escapeHtml(booking.title || '30-Minute Consultation') + '</strong></div>' +
      '<div class="vai-confirm-card__row">When: <strong>' + escapeHtml(booking.fullLabel) + '</strong> (' + escapeHtml(booking.timeZone) + ')</div>' +
      '<div class="vai-confirm-card__row">Attendee: <strong>' + escapeHtml(booking.attendeeName) + '</strong> &middot; ' + escapeHtml(booking.attendeeEmail) + '</div>' +
      (booking.uid ? '<div class="vai-confirm-card__row">Booking ID: <code>' + escapeHtml(booking.uid) + '</code></div>' : '') +
      '<a class="vai-confirm-card__link" href="' + escapeAttr(booking.manageUrl || CAL_BOOKING_URL) + '" target="_blank" rel="noopener noreferrer">View / Manage Booking on Cal.com ↗</a>';
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, '&#39;');
  }

  // ---- Audio Level Visualizer ----
  function startMicVisualizer() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(function (stream) {
        if (state.status !== 'listening') {
          stream.getTracks().forEach(function (t) { t.stop(); });
          return;
        }
        state.micStream = stream;
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        state.audioCtx = new AudioCtx();
        var src = state.audioCtx.createMediaStreamSource(stream);
        var analyser = state.audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        var data = new Uint8Array(analyser.frequencyBinCount);
        function tick() {
          if (state.status !== 'listening') return;
          analyser.getByteFrequencyData(data);
          var sum = 0;
          for (var i = 0; i < data.length; i++) sum += data[i];
          var avg = sum / data.length;
          var scale = 1 + Math.min(0.32, (avg / 110) * 0.32);
          orbBtn.style.setProperty('--vai-level', scale.toFixed(3));
          state.rafId = window.requestAnimationFrame(tick);
        }
        tick();
      })
      .catch(function () {});
  }

  function stopMicVisualizer() {
    if (state.rafId) {
      window.cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    orbBtn.style.setProperty('--vai-level', '1');
    if (state.micStream) {
      state.micStream.getTracks().forEach(function (t) { t.stop(); });
      state.micStream = null;
    }
    if (state.audioCtx) {
      try { state.audioCtx.close(); } catch (e) {}
      state.audioCtx = null;
    }
  }

  // ---- Speech Output (TTS) ----
  function pickBestVoice() {
    if (!hasSpeechSynth) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    var preferred = [
      'Google US English',
      'Microsoft Aria Online',
      'Microsoft Jenny Online',
      'Samantha',
      'Karen',
      'Daniel',
    ];
    for (var i = 0; i < preferred.length; i++) {
      var found = voices.find(function (v) { return v.name.indexOf(preferred[i]) > -1; });
      if (found) return found;
    }
    return voices.find(function (v) { return /^en(-|_)(CA|US|GB)/i.test(v.lang); }) || voices[0] || null;
  }

  function stopSpeaking() {
    if (state.currentAudio) {
      try {
        state.currentAudio.pause();
        state.currentAudio.currentTime = 0;
      } catch (e) {}
      state.currentAudio = null;
    }
    if (hasSpeechSynth) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    if (state.status === 'speaking') {
      setStatus('idle');
    }
  }

  function afterSpeechFinished() {
    if (state.status === 'speaking') {
      setStatus('idle');
    }
    if (state.open && state.handsFree && hasSpeechRec && !state.muted) {
      window.setTimeout(function () {
        if (state.open && state.status === 'idle' && state.handsFree) {
          startListening();
        }
      }, 360);
    }
  }

  function speakBrowserTTS(text) {
    if (!hasSpeechSynth || state.muted || !text) {
      setStatus('idle');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(text);
      var voice = pickBestVoice();
      if (voice) utter.voice = voice;
      utter.lang = 'en-CA';
      utter.rate = 1.03;
      utter.pitch = 1.0;

      var finished = false;
      function done() {
        if (finished) return;
        finished = true;
        afterSpeechFinished();
      }
      utter.onstart = function () { setStatus('speaking'); };
      utter.onend = done;
      utter.onerror = done;

      setStatus('speaking');
      window.speechSynthesis.speak(utter);

      // Safety timeout in case a browser swallows onend
      window.setTimeout(done, Math.max(4500, text.length * 95));
    } catch (e) {
      setStatus('idle');
    }
  }

  function speakText(text) {
    if (state.muted || !text) {
      setStatus('idle');
      return;
    }

    if (state.ttsProvider === 'elevenlabs' || state.ttsProvider === 'openai') {
      setStatus('speaking');
      fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text }),
      })
        .then(function (resp) {
          var ct = resp.headers.get('content-type') || '';
          if (!resp.ok || ct.indexOf('audio') === -1) {
            state.ttsProvider = 'browser';
            speakBrowserTTS(text);
            return null;
          }
          return resp.blob();
        })
        .then(function (blob) {
          if (!blob) return;
          var url = URL.createObjectURL(blob);
          var audio = new Audio(url);
          state.currentAudio = audio;
          audio.onended = function () {
            URL.revokeObjectURL(url);
            state.currentAudio = null;
            afterSpeechFinished();
          };
          audio.onerror = function () {
            URL.revokeObjectURL(url);
            state.currentAudio = null;
            speakBrowserTTS(text);
          };
          audio.play().catch(function () {
            speakBrowserTTS(text);
          });
        })
        .catch(function () {
          speakBrowserTTS(text);
        });
      return;
    }

    speakBrowserTTS(text);
  }

  // ---- Speech Input (STT) ----
  function stopListening() {
    if (state.recognition) {
      try { state.recognition.stop(); } catch (e) {}
      state.recognition = null;
    }
    stopMicVisualizer();
    if (state.interimEl && state.interimEl.parentNode) {
      state.interimEl.parentNode.removeChild(state.interimEl);
      state.interimEl = null;
    }
    if (state.status === 'listening') {
      setStatus('idle');
    }
  }

  function startListening() {
    if (!hasSpeechRec) {
      setStatus('idle', 'Voice input unavailable', 'Your browser does not support Web Speech Recognition. Type below instead!');
      inputEl.focus();
      return;
    }

    stopSpeaking();
    stopListening();

    var rec = new SpeechRecognition();
    rec.lang = 'en-CA';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    state.recognition = rec;

    var finalTranscript = '';

    rec.onstart = function () {
      setStatus('listening');
      startMicVisualizer();
    };

    rec.onresult = function (event) {
      var interim = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += chunk + ' ';
        else interim += chunk;
      }
      var preview = (finalTranscript + interim).trim();
      if (preview) {
        if (!state.interimEl) {
          state.interimEl = addMessage('user', preview, 'vai-msg--interim');
        } else {
          state.interimEl.textContent = preview;
          scrollBottom();
        }
      }
    };

    rec.onerror = function (event) {
      stopMicVisualizer();
      if (state.interimEl && state.interimEl.parentNode) {
        state.interimEl.parentNode.removeChild(state.interimEl);
        state.interimEl = null;
      }
      state.recognition = null;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setStatus('idle', 'Microphone blocked', 'Allow mic access in your browser bar, or type your message below.');
      } else if (event.error === 'no-speech') {
        setStatus('idle', 'Didn’t catch that', 'Tap the orb to speak again, or type below.');
      } else {
        setStatus('idle');
      }
    };

    rec.onend = function () {
      stopMicVisualizer();
      state.recognition = null;
      var text = finalTranscript.trim();
      if (state.interimEl && state.interimEl.parentNode) {
        state.interimEl.parentNode.removeChild(state.interimEl);
        state.interimEl = null;
      }
      if (text) {
        sendUserMessage(text);
      } else if (state.status === 'listening') {
        setStatus('idle');
      }
    };

    try {
      rec.start();
    } catch (e) {
      setStatus('idle');
    }
  }

  // ---- Conversation Turn ----
  function sendUserMessage(text) {
    var clean = String(text || '').trim();
    if (!clean) return;

    stopListening();
    stopSpeaking();

    addMessage('user', clean);
    state.history.push({ role: 'user', content: clean });
    setStatus('thinking');

    fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: clean,
        history: state.history.slice(-12),
        bookingState: state.bookingState,
        timeZone: userTimeZone,
      }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (data.bookingState) {
          state.bookingState = data.bookingState;
        }
        var reply = data.reply || 'I can help answer questions about Smart AI or book a free 30-minute consultation.';
        addMessage('ai', reply);
        state.history.push({ role: 'assistant', content: reply });

        if (data.showLookupForm) {
          renderLookupFormCard();
        }
        if (data.bookings && data.bookings.length) {
          renderBookingsManageCard(data.bookings);
        }
        if (data.availability && data.availability.days && data.availability.days.length) {
          var modeLabel = state.bookingState && state.bookingState.mode === 'reschedule'
            ? 'Pick New Time to Reschedule'
            : 'Live Cal.com Availability (30 min)';
          renderAvailabilityCard(data.availability, data.focusDateKey, modeLabel);
        }
        if (data.showAttendeeForm && state.bookingState && state.bookingState.selectedSlot) {
          renderAttendeeFormCard(state.bookingState.selectedSlot);
        }
        if (data.booking) {
          renderConfirmedBookingCard(data.booking, data.rescheduled ? '✓ Appointment Rescheduled' : '✓ Appointment Confirmed');
        }
        if (data.cancelledBooking) {
          renderCancelledCard(data.cancelledBooking);
        }
        if (data.openCalendarFallback && typeof window.openBookingModal === 'function') {
          var fallbackBtn = document.createElement('button');
          fallbackBtn.type = 'button';
          fallbackBtn.className = 'vai-chip';
          fallbackBtn.textContent = 'Open Cal.com Booking Calendar ↗';
          fallbackBtn.addEventListener('click', function () {
            closePanel();
            window.openBookingModal();
          });
          messagesEl.appendChild(fallbackBtn);
          scrollBottom();
        }

        speakText(data.spokenReply || reply);
      })
      .catch(function () {
        var offlineReply =
          'The voice agent backend is not reachable right now. Please make sure the server is running (npm start) or click "Open Cal.com calendar" below to book your 30-minute consultation directly.';
        addMessage('ai', offlineReply);
        setStatus('idle');
      });
  }

  // ---- Open / Close / Reset ----
  function openPanel(autoSpeakGreeting) {
    state.open = true;
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    document.body.classList.add('vai-open');
    launcher.style.display = 'none';

    if (!state.greeted) {
      state.greeted = true;
      var welcome =
        "Hi! I'm Smart AI's voice assistant. Ask me anything about our custom websites, AI voice agents, workflow automation, or SEO/AEO/GEO — or say \"book an appointment\" to schedule a free 30-minute consultation on Cal.com.";
      addMessage('ai', welcome);
      addQuickChips();
      if (autoSpeakGreeting && !state.muted) {
        speakText(welcome);
      }
    }
  }

  function closePanel() {
    state.open = false;
    stopListening();
    stopSpeaking();
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('vai-open');
    launcher.style.display = '';
  }

  function resetConversation() {
    stopListening();
    stopSpeaking();
    state.history = [];
    state.bookingState = {
      active: false,
      mode: 'book',
      selectedSlot: null,
      targetBooking: null,
      bookings: [],
      name: '',
      email: '',
      notes: '',
      needsField: null,
    };
    state.greeted = false;
    messagesEl.innerHTML = '';
    setStatus('idle');
    openPanel(false);
  }

  // ---- Events ----
  launcher.addEventListener('click', function () {
    openPanel(true);
  });

  closeBtn.addEventListener('click', closePanel);
  resetBtn.addEventListener('click', resetConversation);

  muteBtn.addEventListener('click', function () {
    state.muted = !state.muted;
    muteBtn.classList.toggle('is-muted', state.muted);
    muteBtn.innerHTML = state.muted ? svgIcon('mute') : svgIcon('volume');
    if (state.muted) stopSpeaking();
  });

  handsFreeEl.addEventListener('change', function () {
    state.handsFree = handsFreeEl.checked;
  });

  function toggleVoiceMic() {
    if (state.status === 'listening') {
      stopListening();
    } else if (state.status === 'speaking') {
      stopSpeaking();
      startListening();
    } else {
      startListening();
    }
  }

  orbBtn.addEventListener('click', toggleVoiceMic);
  micBtn.addEventListener('click', toggleVoiceMic);

  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    var val = inputEl.value.trim();
    if (!val) return;
    inputEl.value = '';
    sendUserMessage(val);
  });

  openCalBtn.addEventListener('click', function () {
    closePanel();
    if (typeof window.openBookingModal === 'function') {
      window.openBookingModal();
    } else {
      window.open(CAL_BOOKING_URL, '_blank', 'noopener,noreferrer');
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.open) {
      closePanel();
    }
  });

  // Preload browser speech voices
  if (hasSpeechSynth && typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
    window.speechSynthesis.onvoiceschanged = function () { pickBestVoice(); };
  }

  // Expose global API so app.js hero "Launch Agent" and palette can open the AI Voice Agent
  window.SmartAIVoiceAgent = {
    open: function () { openPanel(true); },
    close: closePanel,
    reset: resetConversation,
    ask: function (prompt) {
      openPanel(false);
      sendUserMessage(prompt);
    },
  };
})();
