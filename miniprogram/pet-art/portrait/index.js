const { CLOUD_ROOT } = require('./assetConfig')
const { loadAssets } = require('./assets')
const rigs = require('./rigs')
const emptyRig = { body: '', blink: '', tail: '', ornament: '' }

Component({
  properties: {
    active: {
      type: Boolean,
      value: false,
      observer(active) {
        if (!active) this.stopReaction()
      },
    },
    species: { type: String, value: 'lynx' },
    still: { type: Boolean, value: false },
    form: { type: String, value: 'adult' },
    label: { type: String, value: '猞猁' },
    theme: {
      type: String,
      value: 'base',
      observer() {
        this.stopReaction()
      },
    },
    colorStyle: String,
    fallbackEmoji: { type: String, value: '🦊' },
  },

  observers: {
    'species, form, theme, still'(species, form) {
      this.stopReaction()
      const layout = rigs[species] && rigs[species][form]
      this.setData({ layout: layout || emptyRig, motionError: false, stillError: false })
      if (this._assetAttached) this.loadAssetUrls()
    },
  },

  data: {
    assetUrls: {}, assetsReady: false, assetsError: false,
    layout: emptyRig,
    reacting: false,
    motionError: false,
    stillError: false,
    ornamentErrors: {},
  },

  lifetimes: {
    attached() { this._assetAttached = true; this.loadAssetUrls() },
    detached() {
      this._assetAttached = false
      this._assetRequest = (this._assetRequest || 0) + 1
      clearTimeout(this.reactionTimer)
    },
  },

  methods: {
    async loadAssetUrls() {
      if (!this._assetAttached) return
      const run = this._assetRequest = (this._assetRequest || 0) + 1
      this.setData({ assetsReady: false, assetsError: false })
      try {
        const urls = await loadAssets(wx, { species: this.data.species, form: this.data.form, theme: this.data.theme, still: this.data.still }, CLOUD_ROOT)
        if (!this._assetAttached || this._assetRequest !== run) return
        this.setData({ assetUrls: urls, assetsReady: true, assetsError: false, motionError: false, stillError: false, ornamentErrors: {} })
      } catch (_) {
        if (this._assetAttached && this._assetRequest === run) this.setData({ assetsReady: false, assetsError: true })
      }
    },
    react() {
      if (!this.data.assetsReady) { if (this.data.assetsError) return this.loadAssetUrls(); return }
      if (this.data.still || !this.data.active || this.data.reacting || this.data.motionError) return
      this.setData({ reacting: true })
      this.reactionTimer = setTimeout(() => this.stopReaction(), 1050)
    },

    stopReaction() {
      clearTimeout(this.reactionTimer)
      if (this.data.reacting) this.setData({ reacting: false })
    },

    onMotionError(event) {
      if (event.currentTarget.dataset.key !== this.data.species + '/' + this.data.form) return
      this.stopReaction()
      this.setData({ motionError: true })
    },

    onStillError(event) {
      if (event.currentTarget.dataset.key === this.data.species + '/' + this.data.form) {
        this.setData({ stillError: true })
      }
    },

    onOrnamentError(event) {
      const id = event.currentTarget.dataset.id
      this.setData({ ['ornamentErrors.' + id]: true })
    },
  },
})
