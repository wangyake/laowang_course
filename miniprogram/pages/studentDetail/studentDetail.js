const util = require('../../utils/util');
const db = wx.cloud.database();
const _ = db.command;

Page({
  data: {
    studentId: '',
    student: {},
    subjects: ['高三数学', '高三英语', '高三物理', '高三生物'],
    currentSubject: '高三数学',
    courseStats: {},
    rechargeList: [],
    defaultTimeList: [{ dayOfWeek: 1, time: '09:00' }],
    weekDayNames: ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    teacherOptions: [],
    selectedTeacherIdx: -1,
    selectedTeacherName: '',
    selectedTeacherId: '',
    newClassDate: '',
    newClassTime: '',
    showRechargeModal: false,
    rechargeData: { addHour: '', amount: '' },
    rechargeTeacherIdx: -1,
    rechargeTeacherName: '',
    rechargeTeacherId: '',
    showEditTimeModal: false,
    showAddClassModal: false,
    showConfirm: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmType: 'primary',
    confirmBtnText: '确认',
    confirmAction: ''
  },

  onLoad(options) {
    if (options.id) {
      this.setData({ studentId: options.id }, () => {
        this.loadStudent();
        this.loadTeachers();
      });
    }
  },

  async loadStudent() {
    try {
      const { data: stu } = await db.collection('student').doc(this.data.studentId).get();
      this.setData({ student: stu || {} });
      this.loadCourseStats();
    } catch (e) {
      wx.showToast({ title: '加载学生失败', icon: 'none' });
    }
  },

  async loadTeachers() {
    try {
      const { data: teachers } = await db.collection('teacher').get();
      const options = teachers.map(t => ({ name: t.name || '未知', id: t._id }));
      // 预选中第一个
      this.setData({
        teacherOptions: options,
        selectedTeacherIdx: options.length > 0 ? 0 : -1,
        selectedTeacherName: options.length > 0 ? options[0].name : '',
        selectedTeacherId: options.length > 0 ? options[0].id : ''
      });
    } catch (e) {}
  },

  async loadCourseStats() {
    const { studentId, currentSubject } = this.data;
    let remainHour = 0, totalAmount = 0, rechargeCount = 0, pendingSettle = 0;

    // 查询 student_course
    const { data: courses } = await db.collection('student_course')
      .where({ studentId, subject: currentSubject }).get();
    if (courses.length > 0) {
      remainHour = courses[0].remainHour || 0;
      if (courses[0].defaultTime) {
        this.setData({ defaultTimeList: courses[0].defaultTime });
      }
    }

    // 查询充值流水
    const { data: recharges } = await db.collection('recharge_one')
      .where({ studentId, subject: currentSubject })
      .orderBy('createTime', 'desc')
      .get();
    rechargeCount = recharges.length;
    totalAmount = recharges.reduce((s, r) => s + (r.amount || 0), 0);

    // 查询待结算课时
    const { data: pendingRecords } = await db.collection('class_record')
      .where({ studentId, subject: currentSubject, settleStatus: false }).get();
    pendingSettle = pendingRecords.reduce((s, r) => s + (r.deductHour || 0), 0);

    // 填充老师名
    const enriched = await Promise.all(recharges.map(async (r) => {
      let teacherName = '未知';
      if (r.teacherId) {
        try {
          const { data: t } = await db.collection('teacher').doc(r.teacherId).get();
          if (t) teacherName = t.name;
        } catch (e) {}
      }
      return {
        ...r,
        teacherName,
        createTimeStr: r.createTime ? util.formatTime(r.createTime) : ''
      };
    }));

    this.setData({
      courseStats: { remainHour, totalAmount, rechargeCount, pendingSettle },
      rechargeList: enriched
    });
  },

  switchSubject(e) {
    const sub = e.currentTarget.dataset.subject;
    this.setData({ currentSubject: sub }, () => this.loadCourseStats());
  },

  onCopyPhone(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.setClipboardData({ data: phone, success: () => wx.showToast({ title: '已复制', icon: 'success' }) });
  },

  // ====== 充值缴费 ======
  showRecharge() {
    this.setData({
      showRechargeModal: true,
      rechargeData: { addHour: '', amount: '' },
      rechargeTeacherIdx: this.data.teacherOptions.length > 0 ? 0 : -1,
      rechargeTeacherName: this.data.teacherOptions.length > 0 ? this.data.teacherOptions[0].name : '',
      rechargeTeacherId: this.data.teacherOptions.length > 0 ? this.data.teacherOptions[0].id : ''
    });
  },
  hideRecharge() { this.setData({ showRechargeModal: false }); },
  onRechargeInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`rechargeData.${field}`]: e.detail.value });
  },
  onRechargeTeacherChange(e) {
    const idx = parseInt(e.detail.value);
    const opt = this.data.teacherOptions[idx];
    if (opt) {
      this.setData({ rechargeTeacherIdx: idx, rechargeTeacherName: opt.name, rechargeTeacherId: opt.id });
    }
  },
  async submitRecharge() {
    const { studentId, currentSubject, rechargeData, rechargeTeacherId } = this.data;
    const addHour = parseInt(rechargeData.addHour);
    const amount = parseFloat(rechargeData.amount);
    if (!addHour || addHour <= 0) return wx.showToast({ title: '请输入有效课时数', icon: 'none' });
    if (!amount || amount <= 0) return wx.showToast({ title: '请输入有效金额', icon: 'none' });
    if (!rechargeTeacherId) return wx.showToast({ title: '请选择授课老师', icon: 'none' });
    if (!studentId) return wx.showToast({ title: '学生信息异常', icon: 'none' });

    try {
      wx.showLoading({ title: '充值中...' });

      // 1. 插入充值流水
      await db.collection('recharge_one').add({
        data: {
          studentId, teacherId: rechargeTeacherId,
          subject: currentSubject, addHour, amount,
          createTime: db.serverDate()
        }
      });

      // 2. 更新或创建 student_course
      const { data: courses } = await db.collection('student_course')
        .where({ studentId, subject: currentSubject }).get();
      if (courses.length > 0) {
        await db.collection('student_course').doc(courses[0]._id).update({
          data: { remainHour: (courses[0].remainHour || 0) + addHour }
        });
      } else {
        await db.collection('student_course').add({
          data: {
            studentId, teacherId: rechargeTeacherId,
            subject: currentSubject, remainHour: addHour,
            defaultTime: [],
            createTime: db.serverDate()
          }
        });
      }

      // 3. 调用云函数生成课表
      try {
        await wx.cloud.callFunction({
          name: 'generateSchedule',
          data: { studentId, subject: currentSubject, teacherId: rechargeTeacherId }
        });
      } catch (e) {
        console.log('云函数生成课表失败，可稍后手动运行', e);
      }

      wx.hideLoading();
      wx.showToast({ title: '充值成功', icon: 'success' });
      this.setData({ showRechargeModal: false });
      this.loadCourseStats();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '充值失败', icon: 'none' });
    }
  },

  // ====== 修改默认计划时间 ======
  showEditTime() { this.setData({ showEditTimeModal: true }); },
  hideEditTime() { this.setData({ showEditTimeModal: false }); },
  stopPropagation() {},

  onDefaultTimeChange(e) {
    const idx = e.currentTarget.dataset.index;
    const val = e.detail.value;
    const key = `defaultTimeList[${idx}].time`;
    this.setData({ [key]: val });
  },
  addDefaultTime() {
    const list = [...this.data.defaultTimeList];
    // 找到最小未使用的 dayOfWeek
    const used = list.map(d => d.dayOfWeek);
    for (let i = 1; i <= 7; i++) {
      if (!used.includes(i)) {
        list.push({ dayOfWeek: i, time: '09:00' });
        break;
      }
    }
    this.setData({ defaultTimeList: list });
  },
  removeDefaultTime(e) {
    const idx = e.currentTarget.dataset.index;
    const list = this.data.defaultTimeList.filter((_, i) => i !== idx);
    this.setData({ defaultTimeList: list });
  },
  async saveDefaultTime() {
    const { studentId, currentSubject, defaultTimeList } = this.data;
    try {
      wx.showLoading({ title: '保存中...' });
      const { data: courses } = await db.collection('student_course')
        .where({ studentId, subject: currentSubject }).get();
      if (courses.length > 0) {
        await db.collection('student_course').doc(courses[0]._id).update({
          data: { defaultTime: defaultTimeList }
        });
      } else {
        // 没有则创建
        await db.collection('student_course').add({
          data: {
            studentId, subject: currentSubject, teacherId: '',
            remainHour: 0, defaultTime: defaultTimeList,
            createTime: db.serverDate()
          }
        });
      }
      wx.showToast({ title: '保存成功', icon: 'success' });
      this.setData({ showEditTimeModal: false });
    } catch (e) {
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // ====== 手动新增单次上课 ======
  showAddClass() {
    const d = new Date();
    this.setData({
      showAddClassModal: true,
      newClassDate: util.formatDate(d),
      newClassTime: util.formatTimeOnly(d)
    });
  },
  hideAddClass() { this.setData({ showAddClassModal: false }); },
  onNewClassDate(e) { this.setData({ newClassDate: e.detail.value }); },
  onNewClassTime(e) { this.setData({ newClassTime: e.detail.value }); },
  onTeacherChange(e) {
    const idx = parseInt(e.detail.value);
    const opt = this.data.teacherOptions[idx];
    if (opt) {
      this.setData({ selectedTeacherIdx: idx, selectedTeacherName: opt.name, selectedTeacherId: opt.id });
    }
  },
  submitAddClass() {
    const { newClassDate, newClassTime, selectedTeacherId } = this.data;
    if (!newClassDate || !newClassTime || !selectedTeacherId) {
      return wx.showToast({ title: '请选择完整信息', icon: 'none' });
    }
    this.setData({
      showAddClassModal: false,
      confirmAction: 'addClass',
      confirmTitle: '确认新增课程',
      confirmDesc: `学生 ${this.data.student.name}\n科目 ${this.data.currentSubject}\n时间 ${newClassDate} ${newClassTime}\n老师 ${this.data.selectedTeacherName}`,
      confirmType: 'primary',
      confirmBtnText: '确认新增',
      showConfirm: true
    });
  },
  async onConfirmAction() {
    this.setData({ showConfirm: false });
    if (this.data.confirmAction === 'addClass') {
      await this.doAddClass();
    }
  },
  onCancelConfirm() { this.setData({ showConfirm: false }); },
  async doAddClass() {
    const { studentId, student, currentSubject, selectedTeacherId, newClassDate, newClassTime } = this.data;
    try {
      wx.showLoading({ title: '新增中...' });
      const fullTime = `${newClassDate} ${newClassTime}:00`;
      await db.collection('class_instance').add({
        data: {
          studentId, teacherId: selectedTeacherId,
          subject: currentSubject, courseId: '',
          scheduledTime: db.serverDate({ offset: Math.floor((new Date(fullTime).getTime() - Date.now()) / 1000) }),
          status: 'pending', isAdjusted: true,
          createTime: db.serverDate()
        }
      });
      wx.showToast({ title: '新增成功', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: '新增失败', icon: 'none' });
    }
  }
});
