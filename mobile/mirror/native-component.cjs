// Adapt local WeChat components to Mor's Web component lifecycle and events.
// The original component sources stay untouched in miniprogram/.
module.exports = function nativeComponent(options) {
  const properties = options.properties || {};
  options.props = Object.fromEntries(Object.entries(properties).map(([key, rule]) => {
    const spec = typeof rule === 'function' ? { type: rule } : rule;
    const value = Object.prototype.hasOwnProperty.call(spec, 'value') ? spec.value : spec.type === String ? '' : spec.type === Boolean ? false : spec.type === Number ? 0 : null;
    return [key, value];
  }));
  function sync(next, initial) {
    const previous = this._nativeProperties || {};
    const values = { ...options.props, ...next };
    const changed = Object.keys(properties).filter(key => initial || previous[key] !== values[key]);
    this._nativeProperties = { ...values };
    this.properties = Object.fromEntries(Object.keys(properties).map(key => [key, values[key]]));
    for (const key of Object.keys(properties)) this.data[key] = values[key];
    for (const key of changed) {
      const observer = properties[key]?.observer;
      if (typeof observer === 'function') observer.call(this, values[key], previous[key]);
    }
    for (const [keys, observer] of Object.entries(options.observers || {})) {
      const fields = keys.split(',').map(key => key.trim());
      if (initial || fields.some(key => changed.includes(key))) observer.apply(this, fields.map(key => values[key]));
    }
  }
  const init = options.onInit, derive = options.deriveDataFromProps;
  options.onInit = function () {
    this.triggerEvent = (name, detail = {}) => {
      const callback = 'on' + name.charAt(0).toUpperCase() + name.slice(1);
      const handler = this._nativeProperties?.[callback] || this.props?.[callback];
      if (typeof handler === 'function') return handler({ type: name, detail });
    };
    sync.call(this, this.props, true); options.lifetimes?.created?.call(this); options.created?.call(this); init?.call(this);
  };
  options.deriveDataFromProps = function (next) { sync.call(this, next, false); derive?.call(this, next); };
  options.didMount = function () { options.lifetimes?.attached?.call(this); options.attached?.call(this); options.lifetimes?.ready?.call(this); options.ready?.call(this); };
  options.didUnmount = function () { options.lifetimes?.detached?.call(this); options.detached?.call(this); };
  delete options.properties;
  return options;
};
