const db = wx.cloud.database();

Page({
  data: {
    teacherList: [],
    showForm: false,
    formMode: 'add',
    formData: { name: '', phone: '', remark: '' },
    editId: '',
    showConfirm: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmType: 'primary',
    confirmBtnText: '确认',
    confirmAction: '',
    deleteId: ''
  },

  onShow() { this.loadTeachers(); },

  async loadTeachers() {
    try {
      const { data: teachers } = await db.collection('teacher')
        .orderBy('sort', 'asc')
        .get();
      this.setData({ teacherList: teachers });
    } catch (e) {
      console.error(e);
    }
  },

  showAddForm() {
    this.setData({
      showForm: true, formMode: 'add',
      formData: { name: '', phone: '', remark: '' },
      editId: ''
    });
  },
  hideForm() { this.setData({ showForm: false }); },
  stopPropagation() {},

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`formData.${field}`]: e.detail.value });
  },

  async submitForm() {
    const { formData, formMode, editId } = this.data;
    if (!formData.name) {
      return wx.showToast({ title: '请输入老师姓名', icon: 'none' });
    }

    try {
      wx.showLoading({ title: formMode === 'add' ? '添加中...' : '保存中...' });
      if (formMode === 'add') {
        await db.collection('teacher').add({
          data: { ...formData, createTime: db.serverDate() }
        });
      } else {
        await db.collection('teacher').doc(editId).update({ data: formData });
      }
      wx.hideLoading();
      wx.showToast({ title: '操作成功', icon: 'success' });
      this.setData({ showForm: false });
      this.loadTeachers();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },

  onEdit(e) {
    const item = e.currentTarget.dataset.item;
    this.setData({
      showForm: true, formMode: 'edit', editId: item._id,
      formData: { name: item.name, phone: item.phone || '', remark: item.remark || '' }
    });
  },

  onDelete(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      showConfirm: true,
      confirmAction: 'delete',
      confirmTitle: '确认删除',
      confirmDesc: '删除后不可恢复，确定删除该老师？',
      confirmType: 'danger',
      confirmBtnText: '确认删除',
      deleteId: id
    });
  },

  async onConfirmAction() {
    this.setData({ showConfirm: false });
    if (this.data.confirmAction === 'delete') {
      try {
        await db.collection('teacher').doc(this.data.deleteId).remove();
        wx.showToast({ title: '删除成功', icon: 'success' });
        this.loadTeachers();
      } catch (e) {
        wx.showToast({ title: '删除失败', icon: 'none' });
      }
    }
  },

  onCancelConfirm() { this.setData({ showConfirm: false }); }
});
