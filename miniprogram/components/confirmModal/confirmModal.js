Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '确认操作' },
    desc: { type: String, value: '' },
    confirmText: { type: String, value: '确认' },
    cancelText: { type: String, value: '取消' },
    type: { type: String, value: 'primary' } // primary | danger
  },
  methods: {
    onCancel() {
      this.triggerEvent('cancel');
    },
    onConfirm() {
      this.triggerEvent('confirm');
    },
    stopPropagation() {}
  }
});
