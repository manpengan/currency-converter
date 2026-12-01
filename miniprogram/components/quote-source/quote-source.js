const PROVIDER_URL = 'https://www.exchangerate-api.com';

Component({
  methods: {
    copySource() {
      wx.setClipboardData({
        data: PROVIDER_URL,
        fail() {
          wx.showModal({ title: '汇率数据来源', content: PROVIDER_URL, showCancel: false });
        },
      });
    },
  },
});
