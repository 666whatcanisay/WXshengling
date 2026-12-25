const { visibleRows } = require('../../utils/chatUi');
Component({
  properties: {
    value: { type: String, value: '', observer(value) {
      this.setData({ hasText: !!String(value || '').trim(), ...(!value ? { rows: 1 } : {}) });
    } },
    placeholder: { type: String, value: '说点什么…' },
    maxlength: { type: Number, value: 1200 },
    locked: { type: Boolean, value: false },
    sendable: { type: Boolean, value: false },
    allowempty: { type: Boolean, value: false },
  },
  data: { rows: 1, hasText: false },
  methods: {
    onInput(e) {
      this.setData({ hasText: !!e.detail.value.trim(), ...(!e.detail.value ? { rows: 1 } : {}) });
      this.triggerEvent('input', { value: e.detail.value });
    },
    onLines(e) {
      const rows = visibleRows(e.detail.lineCount);
      if (rows !== this.data.rows) this.setData({ rows });
    },
    onSend() {
      if (this.data.locked || !this.data.sendable || (!this.data.hasText && !this.data.allowempty)) return;
      this.triggerEvent('send');
    },
    onKeyboard(e) { this.triggerEvent('keyboard', { height: e.detail.height }); },
    onBlur() { this.triggerEvent('blur'); },
  },
});
