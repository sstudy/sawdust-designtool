// SawDust site: the Report a problem and Share a design forms.
//
// The forms post to a small service the developer runs on Cloudflare (services/intake in the
// SawDust repository). With INTAKE_URL or TURNSTILE_SITE_KEY empty, or with JavaScript off, the
// form stays hidden and the page shows only the email and GitHub routes. To turn the forms off,
// empty INTAKE_URL and push.
//
// The checks below are courtesies; the service's own rules are the real ones.

(function () {
  'use strict';

  var INTAKE_URL = 'https://sawdust-intake.sstudy-recipes.workers.dev';
  var TURNSTILE_SITE_KEY = '0x4AAAAAAGmgvT5ObgQw914e';

  var MB = 1024 * 1024;
  var FILE_CAP = 5 * MB;
  var MANIFEST_CAP = 100 * 1024;
  var IMAGE_TYPES = ['image/png', 'image/jpeg'];

  var form = document.getElementById('intake-form');
  var fallback = document.getElementById('intake-fallback');
  var failedLead = document.getElementById('intake-failed');
  var sent = document.getElementById('intake-sent');
  if (!form || !fallback || !sent) return;

  var kind = form.getAttribute('data-intake');
  if (!INTAKE_URL || !TURNSTILE_SITE_KEY) return; // not configured: the fallback block stays

  var button = form.querySelector('button[type=submit]');
  var status = form.querySelector('.status');
  var widgetId = null;

  form.hidden = false;
  fallback.hidden = true;

  // The app opens report.html?version=7.0.0.N.
  var version = form.elements.namedItem('version');
  if (version && !version.value) {
    var v = new URLSearchParams(window.location.search).get('version');
    if (v) version.value = v.slice(0, 40);
  }

  // Share: Send waits for both boxes.
  var boxes = [form.elements.namedItem('licence'), form.elements.namedItem('checked')].filter(Boolean);
  function updateButton() {
    button.disabled = boxes.some(function (b) { return !b.checked; });
  }
  boxes.forEach(function (b) { b.addEventListener('change', updateButton); });
  updateButton();

  // Turnstile, the only third-party script on the site, loaded only when the form is on.
  window.sawdustTurnstileReady = function () {
    widgetId = window.turnstile.render('#turnstile', { sitekey: TURNSTILE_SITE_KEY, action: kind });
  };
  var script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=sawdustTurnstileReady';
  script.async = true;
  script.defer = true;
  document.head.appendChild(script);

  function say(text, isError) {
    status.textContent = text;
    status.classList.toggle('error', !!isError);
  }

  function fileIn(name) {
    var input = form.elements.namedItem(name);
    return input && input.files && input.files.length ? input.files[0] : null;
  }

  function imageProblem(file) {
    if (!file) return null;
    if (IMAGE_TYPES.indexOf(file.type) < 0) return 'The screenshot must be a PNG or JPEG image.';
    if (file.size > FILE_CAP) return 'The screenshot must be 5 MB or smaller.';
    return null;
  }

  async function designProblem(file) {
    if (!file) return 'Please choose your design file.';
    if (!/\.swdt$/i.test(file.name)) {
      return "Please choose the .swdt file itself — not the .chat.json, .log.json or .view.json file beside it.";
    }
    if (file.size > FILE_CAP) return 'The design must be 5 MB or smaller.';
    try {
      var doc = JSON.parse(await file.text());
      if (!doc || typeof doc !== 'object' || !('schemaVersion' in doc)) throw new Error('no schemaVersion');
    } catch (e) {
      return "That doesn't look like a SawDust design file.";
    }
    return null;
  }

  function manifestProblem(file) {
    if (!file) return null;
    if (file.name !== 'template.json') return 'The template manifest must be the file named template.json.';
    if (file.size > MANIFEST_CAP) return 'template.json must be 100 KB or smaller.';
    return null;
  }

  async function courtesyProblem() {
    if (kind === 'share') {
      var problem = await designProblem(fileIn('design'));
      if (problem) return problem;
      if (!fileIn('screenshot')) return 'Please choose a screenshot of the design.';
      return imageProblem(fileIn('screenshot')) || manifestProblem(fileIn('manifest'));
    }
    return imageProblem(fileIn('screenshot'));
  }

  function showFailed(message) {
    failedLead.hidden = false;
    fallback.hidden = false;
    var detail = failedLead.querySelector('.detail');
    if (detail) detail.textContent = message ? ' (' + message + ')' : '';
    if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
    fallback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function showSent(ref) {
    form.hidden = true;
    fallback.hidden = true;
    sent.querySelector('.ref').textContent = ref;
    sent.hidden = false;
    sent.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    failedLead.hidden = true;
    fallback.hidden = true;

    var problem = await courtesyProblem();
    if (problem) {
      say(problem, true);
      return;
    }

    var data = new FormData(form); // the browser sets the multipart boundary itself
    if (!data.get('cf-turnstile-response')) {
      if (!window.turnstile) {
        say('The check that you are a person could not load.', true);
        showFailed();
      } else {
        say('Please complete the check that you are a person, just above Send.', true);
      }
      return;
    }

    button.disabled = true;
    button.textContent = 'Sending…';
    say('');
    try {
      var res = await fetch(INTAKE_URL.replace(/\/+$/, '') + '/' + kind, { method: 'POST', body: data });
      var answer = null;
      try { answer = await res.json(); } catch (e) { answer = null; }
      if (res.ok && answer && answer.ok && answer.ref) {
        showSent(answer.ref);
        return;
      }
      if (answer && answer.field && form.elements.namedItem(answer.field)) {
        var field = form.elements.namedItem(answer.field);
        if (field.focus) field.focus();
      }
      say(answer && answer.message ? answer.message : '', true);
      showFailed();
    } catch (e) {
      showFailed();
    } finally {
      button.textContent = 'Send';
      updateButton();
    }
  });
})();
