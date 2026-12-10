/* Siri AI-inspired luminous typing indicator controller.
   Hides the native input caret and drives a warm-white glowing vertical indicator
   that smoothly breathes when idle and glides cleanly with typed characters. */

export class SiriCaret {
  constructor(input, caretEl, mirrorEl, placeholderEl) {
    this.input = input;
    this.caret = caretEl;
    this.mirror = mirrorEl;
    this.placeholder = placeholderEl;
    this.idleTimer = null;
    this.focused = false;
    this.alwaysShowWhenEmpty = true;

    this._onInput = () => {
      this._markTyping();
      this.sync();
    };
    this._onMove = () => {
      this._markTyping();
      this.sync();
    };
    this._onFocus = () => {
      this.focused = true;
      this.caret.classList.add('is-focused');
      this.sync(true);
    };
    this._onBlur = () => {
      this.focused = false;
      this.caret.classList.remove('is-focused');
      this.caret.classList.remove('is-typing');
      this.sync(true);
    };
    this._onResize = () => this.sync(true);

    input.addEventListener('input', this._onInput);
    input.addEventListener('keydown', this._onMove);
    input.addEventListener('keyup', this._onMove);
    input.addEventListener('click', this._onMove);
    input.addEventListener('select', this._onMove);
    input.addEventListener('scroll', this._onResize);
    input.addEventListener('focus', this._onFocus);
    input.addEventListener('blur', this._onBlur);
    window.addEventListener('resize', this._onResize);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => this.sync(true));
    }

    this.sync(true);
  }

  setOnboardingMode(isOnboarding) {
    this.alwaysShowWhenEmpty = isOnboarding;
    this.sync(true);
  }

  _markTyping() {
    this.caret.classList.add('is-typing');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.caret.classList.remove('is-typing');
    }, 420);
  }

  _syncMirrorFont() {
    const cs = getComputedStyle(this.input);
    const ms = this.mirror.style;
    ms.fontFamily = cs.fontFamily;
    ms.fontSize = cs.fontSize;
    ms.fontWeight = cs.fontWeight;
    ms.letterSpacing = cs.letterSpacing;
    ms.fontVariantNumeric = cs.fontVariantNumeric;
    ms.fontFeatureSettings = cs.fontFeatureSettings;
  }

  sync(instant = false) {
    const val = this.input.value;
    const isEmpty = val.length === 0;

    if (this.placeholder) {
      this.placeholder.classList.toggle('is-hidden', !isEmpty);
    }

    const isFocused = document.activeElement === this.input;
    this.focused = isFocused;
    this.caret.classList.toggle('is-focused', isFocused);

    const start = this.input.selectionStart ?? val.length;
    const end = this.input.selectionEnd ?? start;
    const hasSelection = isFocused && start !== end;

    // Show when focused (and no range selection), OR on the initial blank-space screen
    // when empty so the glowing Siri indicator is always alive and inviting.
    const visible = !hasSelection && (isFocused || (this.alwaysShowWhenEmpty && isEmpty));
    this.caret.classList.toggle('is-visible', visible);

    if (!visible) return;

    this._syncMirrorFont();
    const before = val.slice(0, start);
    this.mirror.textContent = before;

    const textWidth = this.mirror.getBoundingClientRect().width;
    const scrollLeft = this.input.scrollLeft || 0;
    const opticalGap = before.length > 0 ? 1.5 : 0;
    const maxX = Math.max(0, this.input.clientWidth - 2);
    const x = Math.max(0, Math.min(maxX, textWidth - scrollLeft + opticalGap));

    if (instant) {
      this.caret.classList.add('is-instant');
      this.caret.style.setProperty('--caret-x', `${x.toFixed(2)}px`);
      // Force layout commit so future updates animate smoothly
      void this.caret.offsetWidth;
      this.caret.classList.remove('is-instant');
    } else {
      this.caret.style.setProperty('--caret-x', `${x.toFixed(2)}px`);
    }
  }

  destroy() {
    clearTimeout(this.idleTimer);
    this.input.removeEventListener('input', this._onInput);
    this.input.removeEventListener('keydown', this._onMove);
    this.input.removeEventListener('keyup', this._onMove);
    this.input.removeEventListener('click', this._onMove);
    this.input.removeEventListener('select', this._onMove);
    this.input.removeEventListener('scroll', this._onResize);
    this.input.removeEventListener('focus', this._onFocus);
    this.input.removeEventListener('blur', this._onBlur);
    window.removeEventListener('resize', this._onResize);
  }
}
