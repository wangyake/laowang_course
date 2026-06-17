const db = wx.cloud.database();
const _ = db.command;

Page({
  data: {
    studentList: [],
    showForm: false,
    formMode: 'add', // add | edit
    formData: { name: '', phone: '', school: '', age: '', remark: '' },
    editId: ''
  },

  onShow() { this.loadStudents(); },

  async loadStudents() {
    try {
      wx.showLoading({ title: '加载中...' });
      const { data: students } = await db.collection('student').get();

      // 查询每个学生的剩余课时和待上课实例
      const enriched = await Promise.all(students.map(async (stu) => {
        let remainHour = 0;
        let pendingCount = 0;

        const { data: courses } = await db.collection('student_course')
          .where({ studentId: stu._id }).get();
        courses.forEach(c => { remainHour += c.remainHour || 0; });

        const now = new Date();
        const { data: instances } = await db.collection('class_instance')
          .where({ studentId: stu._id, status: 'pending', scheduledTime: _.gte(now) }).get();
        pendingCount = instances.length;

        return {
          _id: stu._id,
          name: stu.name || '',
          phone: stu.phone || '',
          school: stu.school || '',
          age: stu.age || '',
          remark: stu.remark || '',
          remainHour,
          pendingCount,
          needArrange: remainHour > 0 && pendingCount === 0 // 有剩余课时但无待上课实例
        };
      }));

      // 排序：needArrange 置顶 > 有pending课程 > 其余（课时用完放末尾）
      enriched.sort((a, b) => {
        if (a.needArrange !== b.needArrange) return a.needArrange ? -1 : 1;
        if ((a.pendingCount > 0) !== (b.pendingCount > 0)) return a.pendingCount > 0 ? -1 : 1;
        if ((a.remainHour > 0) !== (b.remainHour > 0)) return a.remainHour > 0 ? -1 : 1;
        return 0;
      });

      wx.hideLoading();
      this.setData({ studentList: enriched });
    } catch (e) {
      wx.hideLoading();
      console.error('加载学生列表失败', e);
    }
  },

  showAddForm() {
    this.setData({ showForm: true, formMode: 'add', formData: { name: '', phone: '', school: '', age: '', remark: '' }, editId: '' });
  },
  hideForm() { this.setData({ showForm: false }); },
  stopPropagation() {},

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    this.setData({ [`formData.${field}`]: value });
  },

  async submitForm() {
    const { formData, formMode, editId } = this.data;
    if (!formData.name || !formData.phone || !formData.school) {
      return wx.showToast({ title: '请填写姓名、手机号和学校', icon: 'none' });
    }
    if (!/^1\d{10}$/.test(formData.phone)) {
      return wx.showToast({ title: '请输入正确手机号', icon: 'none' });
    }

    try {
      wx.showLoading({ title: formMode === 'add' ? '添加中...' : '保存中...' });
      const data = {
        name: formData.name,
        phone: formData.phone,
        school: formData.school,
        age: formData.age || '',
        remark: formData.remark || ''
      };

      if (formMode === 'add') {
        await db.collection('student').add({ data: { ...data, createTime: db.serverDate() } });
        wx.showToast({ title: '添加成功', icon: 'success' });
      } else {
        await db.collection('student').doc(editId).update({ data });
        wx.showToast({ title: '修改成功', icon: 'success' });
      }

      this.setData({ showForm: false });
      this.loadStudents();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '操作失败', icon: 'none' });
      console.error(e);
    }
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/studentDetail/studentDetail?id=${id}` });
  }
});
