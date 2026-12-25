// Mor lacks textarea linechange. Limit this compatibility hook to our shared
// composer; keep all business forms and native WeChat behavior unchanged.
module.exports = function (source) {
  const marker = '    _updateHeight() {';
  if (!source.includes(marker)) throw new Error('Mor textarea changed; review composer compatibility');
  const styled = source.replace('      .count-warp {', `
      :host(.composer-textarea) textarea::placeholder { color: #B0C1A9; opacity: 1; }
      :host(.composer-textarea) textarea { scrollbar-width: thin; scrollbar-color: #78937A transparent; }
      :host(.composer-textarea) textarea::-webkit-scrollbar { width: 4px; background: transparent; }
      :host(.composer-textarea) textarea::-webkit-scrollbar-thumb { background: #78937A; border-radius: 4px; }
      .count-warp {`);
  return styled.replace(marker, marker + `
        if (this.classList.contains('composer-textarea') && this.inputElement) {
            const input = this.inputElement;
            const oldHeight = input.style.height, oldMin = input.style.minHeight;
            input.style.minHeight = '0px'; input.style.height = '0px';
            const line = parseFloat(getComputedStyle(input).lineHeight) || 22;
            const count = Math.max(1, Math.round(input.scrollHeight / line));
            input.style.height = oldHeight; input.style.minHeight = oldMin;
            if (this._forestLineCount !== count) {
                this._forestLineCount = count;
                this.dispatchEvent(new CustomEvent('linechange', {detail:{lineCount:count}, bubbles:true}));
            }
        }
`);
};
