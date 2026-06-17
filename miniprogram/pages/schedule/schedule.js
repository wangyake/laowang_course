const util = require('../../utils/util');
const db = wx.cloud.database();
const _ = db.command;

Page({
  data: {
    classList: [],
    showActionSheet: false,
    selectedCard: null,
    selectedIndex: -1,
    showTimePicker: false,
    newDate: '',
    newTime: '',
    showConfirm: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmType: 'primary',
    confirmBtnText: '确认',
    confirmAction: ''
  },

  onShow() {
    this.loadAll();
  },

  async loadAll() {
    try {
      wx.showLoading({ title: '加载中...' });
      const now = new Date();
      const { data: instances } = await db.collection('class_instance')
        .where({ status: 'pending', scheduledTime: _.gte(now) })
        .orderBy('scheduledTime', 'asc')
        .get();

      const list = await this.enrichList(instances);
      wx.hideLoading();
      this.setData({ classList: list });
    } catch (e) {
      wx.hideLoading();
      console.error(e);
    }
  },

  async enrichList(instances) {
    const results = [];
    for (const item of instances) {
      let studentName = '未知', studentPhone = '', teacherName = '未知', remainHour = 0;
      if (item.studentId) {
        try {
          const { data: stu } = await db.collection('student').doc(item.studentId).get();
          if (stu) { studentName = stu.name; studentPhone = stu.phone; }
        } catch (e) {}
      }
      if (item.teacherId) {
        try {
          const { data: tea } = await db.collection('teacher').doc(item.teacherId).get();
          if (tea) teacherName = tea.name;
        } catch (e) {}
      }
      if (item.studentId && item.subject) {
        try {
          const { data: cs } = await db.collection('student_course').where({ studentId: item.studentId, subject: item.subject }).get();
          if (cs.length > 0) remainHour = cs[0].remainHour || 0;
        } catch (e) {}
      }
      results.push({
        _id: item._id, studentId: item.studentId, teacherId: item.teacherId, subject: item.subject,
        studentName, studentPhone, teacherName, remainHour,
        timeStr: util.formatTime(item.scheduledTime),
        isAdjusted: item.isAdjusted || false
      });
    }
    return results;
  },

  onCardTap(e) {
    const idx = e.currentTarget.dataset.index;
    this.setData({ selectedCard: this.data.classList[idx], selectedIndex: idx, showActionSheet: true });
  },
  closeSheet() { this.setData({ showActionSheet: false }); },
  stopPropagation() {},
  onCopyPhone(e) {
    const p = e.currentTarget.dataset.phone;
    if (p) wx.setClipboardData({ data: p, success: () => wx.showToast({ title: '已复制', icon: 'success' }) });
  },

  onAdjustTime() {
    this.closeSheet();
    const c = this.data.selectedCard;
    if (!c) return;
    const d = new Date(c.timeStr);
    this.setData({ showTimePicker: true, newDate: util.formatDate(d), newTime: util.formatTimeOnly(d) });
  },
  onDeductClass() {
    this.closeSheet();
    const c = this.data.selectedCard;
    if (!c) return;
    this.setData({
      confirmAction: 'deduct', showConfirm: true, confirmTitle: '确认扣除课时',
      confirmDesc: `学生 ${c.studentName}\n科目 ${c.subject}\n确认扣除1节课时？`,
      confirmType: 'primary', confirmBtnText: '确认扣课时'
    });
  },
  onLeaveRequest() {
    this.closeSheet();
    const c = this.data.selectedCard;
    if (!c) return;
    this.setData({
      confirmAction: 'leave', showConfirm: true, confirmTitle: '确认请假',
      confirmDesc: `学生 ${c.studentName}\n科目 ${c.subject}\n标记为请假，不消耗课时`,
      confirmType: 'danger', confirmBtnText: '确认请假'
    });
  },

  onDateChange(e) { this.setData({ newDate: e.detail.value }); },
  onTimeChange(e) { this.setData({ newTime: e.detail.value }); },
  cancelTimePicker() { this.setData({ showTimePicker: false }); },
  confirmTimeChange() {
    const { newDate, newTime } = this.data;
    if (!newDate || !newTime) return wx.showToast({ title: '请选择完整时间', icon: 'none' });
    this.setData({
      showTimePicker: false, confirmAction: 'adjust', showConfirm: true,
      confirmTitle: '确认修改时间', confirmDesc: `修改为\n${newDate} ${newTime}`,
      confirmType: 'primary', confirmBtnText: '确认修改'
    });
  },

  async onConfirmAction() {
    this.setData({ showConfirm: false });
    const action = this.data.confirmAction;
    const card = this.data.selectedCard;
    if (!card) return;
    try {
      wx.showLoading({ title: '处理中...' });
      if (action === 'adjust') {
        const nt = `${this.data.newDate} ${this.data.newTime}:00`;
        await db.collection('class_instance').doc(card._id).update({
          data: { scheduledTime: db.serverDate({ offset: Math.floor((new Date(nt).getTime() - Date.now()) / 1000) }), isAdjusted: true }
        });
        await db.collection('student_custom_time').add({ data: { studentId: card.studentId, teacherId: card.teacherId, subject: card.subject, targetClassDate: card.timeStr, newFullTime: nt, type: 'adjust', status: 'done', createTime: db.serverDate() } });
      } else if (action === 'deduct') {
        await db.collection('class_instance').doc(card._id).update({ data: { status: 'done' } });
        await db.collection('class_record').add({ data: { studentId: card.studentId, teacherId: card.teacherId, subject: card.subject, deductHour: 1, actualClassTime: db.serverDate(), settleStatus: false, createTime: db.serverDate() } });
        const { data: cs } = await db.collection('student_course').where({ studentId: card.studentId, subject: card.subject }).get();
        if (cs.length > 0) await db.collection('student_course').doc(cs[0]._id).update({ data: { remainHour: Math.max(0, (cs[0].remainHour || 0) - 1) } });
      } else if (action === 'leave') {
        await db.collection('class_instance').doc(card._id).update({ data: { status: 'leave' } });
        await db.collection('student_custom_time').add({ data: { studentId: card.studentId, teacherId: card.teacherId, subject: card.subject, targetClassDate: card.timeStr, newFullTime: '', type: 'leave', status: 'done', createTime: db.serverDate() } });
      }
      wx.hideLoading();
      wx.showToast({ title: '操作成功', icon: 'success' });
      this.loadAll();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },
  onCancelConfirm() { this.setData({ showConfirm: false }); }
});
