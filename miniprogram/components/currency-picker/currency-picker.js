const { getPickerRows, getCurrency } = require('../../utils/currencies');

const BATCH_SIZE = 40;

Component({
  properties: {
    show: { type: Boolean, value: false },
    current: { type: String, value: '' },
    initialMode: { type: String, value: 'currency' },
    favorites: { type: Array, value: [] },
  },
  data: { mode: 'currency', query: '', rows: [], topAnchor: 'picker-top-a', selectedKey: '' },

  observers: {
    show(open) {
      if (open) this.showResults(this.data.initialMode === 'country' ? 'country' : 'currency', '');
    },
    favorites() {
      if (this.data.show) this.showResults(this.data.mode, this.data.query);
    },
  },

  methods: {
    showResults(mode, query) {
      this.matches = getPickerRows(mode, query, this.data.favorites);
      const topAnchor = this.data.topAnchor === 'picker-top-a' ? 'picker-top-b' : 'picker-top-a';
      // Every place sharing the chosen currency would otherwise read as 已选; mark only
      // the first, which the place order puts on the currency's own issuing country.
      const selected = this.matches.find(row => row.code === this.data.current);
      this.setData({
        mode, query, topAnchor, selectedKey: selected ? selected.key : '',
        rows: this.matches.slice(0, BATCH_SIZE),
      });
    },
    handleQuery(event) {
      this.showResults(this.data.mode, event.detail.value);
    },
    handleMode(event) {
      this.showResults(event.currentTarget.dataset.mode, this.data.query);
    },
    handleMore() {
      const size = this.data.rows.length;
      if (this.matches && size < this.matches.length) {
        this.setData({ rows: this.matches.slice(0, size + BATCH_SIZE) });
      }
    },
    handleSelect(event) {
      const code = event.currentTarget.dataset.code;
      if (getCurrency(code)) this.triggerEvent('select', { code });
    },
    handleClose() {
      this.triggerEvent('close');
    },
    stopPropagation() {},
  },
});
