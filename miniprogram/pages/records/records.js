const util = require('../../utils/util');
const db = wx.cloud.database();
const _ = db.command;

Page({
  data: {
    records: [],
    teachers: [],
    students: [],
    subjects: ['全部', '高三数学', '高三英语', '高三物理', '高三生物'],
    filter: {
      teacherId: '',
      studentId: '',
      subject: '全部',
      settleStatus: '' // ''全部 | true已结清 | false未结算
    },
    showTeacherPicker: false,
    showStudentPicker: false,
    selectedTeacherIdx: 0,
    selectedStudentIdx: 0,
    batchMode: false,
    batchIds: [],
    showConfirm: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmType: 'primary',
    confirmBtnText: '确认',
    confirmAction: ''
  },

  onShow() {
    this.loadFilters();
    this.loadRecords();
  },

  async loadFilters() {
    try {
      const [{ data: teachers }, { data: students }] = await Promise.all([
        db.collection('teacher').orderBy('sort', 'asc').get(),
        db.collection('student').get()
      ]);
      this.setData({ teachers, students });
    } catch (e) {}
  },

  async loadRecords() {
    try {
      wx.showLoading({ title: '加载中...' });
      const { filter } = this.data;
      const conditions = [];

      if (filter.teacherId) conditions.push({ teacherId: filter.teacherId });
      if (filter.studentId) conditions.push({ studentId: filter.studentId });
      if (filter.subject && filter.subject !== '全部') conditions.push({ subject: filter.subject });
      if (filter.settleStatus === 'true') conditions.push({ settleStatus: true });
      else if (filter.settleStatus === 'false') conditions.push({ settleStatus: false });

      const query = conditions.length > 0 ? { $and: conditions.map(c => _.or([c])) } : {};
      // 简化写法
      let q = {};
      if (filter.teacherId) q.teacherId = filter.teacherId;
      if (filter.studentId) q.studentId = filter.studentId;
      if (filter.subject && filter.subject !== '全部') q.subject = filter.subject;
      if (filter.settleStatus === 'true') q.settleStatus = true;
      else if (filter.settleStatus === 'false') q.settleStatus = false;

      const { data: records } = await db.collection('class_record')
        .where(Object.keys(q).length > 0 ? q : {})
        .orderBy('actualClassTime', 'desc')
        .get();

      const enriched = await Promise.all(records.map(async (r) => {
        let studentName = '未知', studentSchool = '', studentAge = '', teacherName = '未知';
        if (r.studentId) {
          try {
            const { data: s } = await db.collection('student').doc(r.studentId).get();
            if (s) { studentName = s.name; studentSchool = s.school; studentAge = s.age; }
          } catch (e) {}
        }
        if (r.teacherId) {
          try {
            const { data: t } = await db.collection('teacher').doc(r.teacherId).get();
            if (t) teacherName = t.name;
          } catch (e) {}
        }

        const studentLabel = studentSchool ? `${studentName}（${studentSchool}${studentAge ? '·'+studentAge+'岁' : ''}）` : studentName;

        return {
          _id: r._id,
          studentLabel,
          studentName, studentSchool, studentAge,
          teacherName, subject: r.subject,
          deductHour: r.deductHour || 1,
          settleStatus: r.settleStatus || false,
          actualClassTime: r.actualClassTime ? util.formatTime(r.actualClassTime) : ''
        };
      }));

      wx.hideLoading();
      this.setData({ records: enriched, batchIds: [], batchMode: false });
    } catch (e) {
      wx.hideLoading();
      console.error(e);
    }
  },

  // 筛选器
  onSubjectChange(e) {
    const idx = e.detail.value;
    this.setData({ 'filter.subject': this.data.subjects[idx] }, () => this.loadRecords());
  },
  openTeacherPicker() { this.setData({ showTeacherPicker: true }); },
  closeTeacherPicker() { this.setData({ showTeacherPicker: false }); },
  onTeacherSelect(e) {
    const idx = e.currentTarget.dataset.index;
    const teacher = this.data.teachers[idx];
    this.setData({
      showTeacherPicker: false,
      'filter.teacherId': teacher ? teacher._id : '',
      selectedTeacherIdx: teacher ? idx + 1 : 0
    }, () => this.loadRecords());
  },
  clearTeacherFilter() {
    this.setData({ 'filter.teacherId': '', selectedTeacherIdx: 0 }, () => this.loadRecords());
  },

  openStudentPicker() { this.setData({ showStudentPicker: true }); },
  closeStudentPicker() { this.setData({ showStudentPicker: false }); },
  onStudentSelect(e) {
    const idx = e.currentTarget.dataset.index;
    const student = this.data.students[idx];
    this.setData({
      showStudentPicker: false,
      'filter.studentId': student ? student._id : '',
      selectedStudentIdx: student ? idx + 1 : 0
    }, () => this.loadRecords());
  },
  clearStudentFilter() {
    this.setData({ 'filter.studentId': '', selectedStudentIdx: 0 }, () => this.loadRecords());
  },

  onSettleFilter(e) {
    const val = e.currentTarget.dataset.value;
    this.setData({ 'filter.settleStatus': val }, () => this.loadRecords());
  },

  // 单条结清
  onSingleSettle(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      confirmAction: 'singleSettle',
      confirmTitle: '确认结清',
      confirmDesc: '确认该条上课记录已与老师结清费用？',
      confirmType: 'primary',
      confirmBtnText: '确认结清',
      showConfirm: true,
      settleIds: [id]
    });
  },

  // 批量模式
  toggleBatchMode() {
    this.setData({ batchMode: !this.data.batchMode, batchIds: [] });
  },
  onBatchCheck(e) {
    const id = e.currentTarget.dataset.id;
    let ids = [...this.data.batchIds];
    if (ids.includes(id)) {
      ids = ids.filter(i => i !== id);
    } else {
      ids.push(id);
    }
    this.setData({ batchIds: ids });
  },
  onBatchSettle() {
    const ids = this.data.batchIds;
    if (ids.length === 0) return wx.showToast({ title: '请选择记录', icon: 'none' });
    this.setData({
      confirmAction: 'batchSettle',
      confirmTitle: '批量结清',
      confirmDesc: `确认将选中的 ${ids.length} 条记录标记为已结清？`,
      confirmType: 'primary',
      confirmBtnText: '确认批量结清',
      showConfirm: true,
      settleIds: ids
    });
  },

  async onConfirmAction() {
    this.setData({ showConfirm: false });
    const ids = this.data.settleIds || [];
    try {
      wx.showLoading({ title: '处理中...' });
      const batch = db.batch();
      ids.forEach(id => {
        batch.update({
          collection: 'class_record',
          docId: id,
          data: { settleStatus: true }
        });
      });
      await batch.commit();
      wx.hideLoading();
      wx.showToast({ title: '操作成功', icon: 'success' });
      this.loadRecords();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },
  onCancelConfirm() { this.setData({ showConfirm: false }); }
});
