const util = require('../../utils/util');
const db = wx.cloud.database();
const _ = db.command;

Page({
  data: {
    classList: [],
    showActionSheet: false,
    selectedCard: null,
    selectedIndex: -1,

    // 调时间
    showTimePicker: false,
    newDate: '',
    newTime: '',

    // 二次确认
    showConfirm: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmType: 'primary',
    confirmBtnText: '确认',
    confirmAction: '' // adjust | deduct | leave
  },

  onShow() {
    this.loadClassList();
  },

  onPullDownRefresh() {
    this.loadClassList().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  async loadClassList() {
    try {
      wx.showLoading({ title: '加载中...' });
      // 查询所有 pending 状态的课程实例
      const now = new Date();
      const { data: instances } = await db.collection('class_instance')
        .where({
          status: 'pending',
          scheduledTime: _.gte(now)
        })
        .orderBy('scheduledTime', 'asc')
        .get();

      // 如果没有数据，尝试从 student_course 生成
      if (instances.length === 0) {
        await this.generateInitialSchedule();
        const { data: retry } = await db.collection('class_instance')
          .where({ status: 'pending', scheduledTime: _.gte(now) })
          .orderBy('scheduledTime', 'asc')
          .get();
        if (retry.length === 0) {
          wx.hideLoading();
          this.setData({ classList: [] });
          return;
        }
        // 取前5条
        const top5 = retry.slice(0, 5);
        await this.enrichCards(top5);
        return;
      }

      const top5 = instances.slice(0, 5);
      await this.enrichCards(top5);
    } catch (e) {
      console.error('加载课程失败', e);
      wx.hideLoading();
    }
  },

  async enrichCards(instances) {
    const cardPromises = instances.map(async (item) => {
      const subject = item.subject || '';
      let studentName = '未知';
      let studentPhone = '';
      let teacherName = '未知';
      let remainHour = 0;

      if (item.studentId) {
        try {
          const { data: stu } = await db.collection('student').doc(item.studentId).get();
          if (stu) {
            studentName = stu.name || '未知';
            studentPhone = stu.phone || '';
          }
        } catch (e) {}
      }

      if (item.teacherId) {
        try {
          const { data: tea } = await db.collection('teacher').doc(item.teacherId).get();
          if (tea) teacherName = tea.name || '未知';
        } catch (e) {}
      }

      // 查询剩余课时
      if (item.studentId && item.subject) {
        try {
          const { data: courses } = await db.collection('student_course')
            .where({
              studentId: item.studentId,
              subject: item.subject
            }).get();
          if (courses.length > 0) {
            remainHour = courses[0].remainHour || 0;
          }
        } catch (e) {}
      }

      const timeStr = util.formatTime(item.scheduledTime);

      return {
        _id: item._id,
        studentId: item.studentId,
        teacherId: item.teacherId,
        courseId: item.courseId,
        subject,
        studentName,
        studentPhone,
        teacherName,
        remainHour,
        timeStr,
        scheduledTime: item.scheduledTime,
        isAdjusted: item.isAdjusted || false,
        status: item.status
      };
    });

    const classList = await Promise.all(cardPromises);
    wx.hideLoading();
    this.setData({ classList });
  },

  async generateInitialSchedule() {
    try {
      const { data: courses } = await db.collection('student_course').get();
      for (const course of courses) {
        if (!course.defaultTime || course.defaultTime.length === 0) continue;
        const instances = util.generateClassInstances(course);
        if (instances.length === 0) continue;

        // 批量插入
        const batch = db.batch();
        instances.forEach(inst => {
          batch.add({
            collection: 'class_instance',
            data: {
              ...inst,
              scheduledTime: db.serverDate({ offset: Math.floor((inst.scheduledTime.getTime() - Date.now()) / 1000) })
            }
          });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error('生成初始课表失败', e);
    }
  },

  // 点击卡片
  onCardTap(e) {
    const index = e.currentTarget.dataset.index;
    const card = this.data.classList[index];
    this.setData({
      selectedCard: card,
      selectedIndex: index,
      showActionSheet: true
    });
  },

  closeActionSheet() {
    this.setData({ showActionSheet: false });
  },

  stopPropagation() {},

  // 复制手机号
  onCopyPhone(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) {
      wx.setClipboardData({
        data: phone,
        success: () => {
          wx.showToast({ title: '已复制', icon: 'success' });
        }
      });
    }
  },

  // 查看更多
  goAllSchedule() {
    wx.navigateTo({ url: '/pages/schedule/schedule' });
  },

  // 小班安排
  goSmallClass() {
    wx.navigateTo({ url: '/pages/smallClass/smallClass' });
  },

  // ====== 操作弹窗 3个按钮 ======

  // ① 修改本次上课时间
  onAdjustTime() {
    this.closeActionSheet();
    const card = this.data.selectedCard;
    if (!card) return;

    const d = new Date(card.scheduledTime);
    const dateStr = util.formatDate(d);
    const timeStr = util.formatTimeOnly(d);

    this.setData({
      showTimePicker: true,
      newDate: dateStr,
      newTime: timeStr,
      confirmAction: ''
    });
  },

  onDateChange(e) {
    this.setData({ newDate: e.detail.value });
  },
  onTimeChange(e) {
    this.setData({ newTime: e.detail.value });
  },

  cancelTimePicker() {
    this.setData({ showTimePicker: false });
  },

  confirmTimeChange() {
    const { newDate, newTime, selectedCard } = this.data;
    if (!newDate || !newTime) {
      wx.showToast({ title: '请选择完整时间', icon: 'none' });
      return;
    }
    const newFullTime = `${newDate} ${newTime}:00`;
    this.setData({
      showTimePicker: false,
      confirmAction: 'adjust',
      confirmTitle: '确认修改时间',
      confirmDesc: `将课程时间修改为\n${newFullTime}`,
      confirmType: 'primary',
      confirmBtnText: '确认修改',
      showConfirm: true
    });
  },

  // ② 上完课扣除课时
  onDeductClass() {
    this.closeActionSheet();
    const card = this.data.selectedCard;
    if (!card) return;
    this.setData({
      confirmAction: 'deduct',
      confirmTitle: '确认扣除课时',
      confirmDesc: `学生 ${card.studentName}\n科目 ${card.subject}\n扣除1节课时\n确认该生已完成本次课程？`,
      confirmType: 'primary',
      confirmBtnText: '确认扣课时',
      showConfirm: true
    });
  },

  // ③ 本次请假
  onLeaveRequest() {
    this.closeActionSheet();
    const card = this.data.selectedCard;
    if (!card) return;
    this.setData({
      confirmAction: 'leave',
      confirmTitle: '确认请假',
      confirmDesc: `学生 ${card.studentName}\n科目 ${card.subject}\n标记为请假，不消耗课时\n确认操作？`,
      confirmType: 'danger',
      confirmBtnText: '确认请假',
      showConfirm: true
    });
  },

  // 二次确认回调
  async onConfirmAction() {
    this.setData({ showConfirm: false });
    const action = this.data.confirmAction;
    const card = this.data.selectedCard;
    if (!card) return;

    try {
      wx.showLoading({ title: '处理中...' });

      if (action === 'adjust') {
        await this.doAdjustTime(card);
      } else if (action === 'deduct') {
        await this.doDeductClass(card);
      } else if (action === 'leave') {
        await this.doLeave(card);
      }

      wx.hideLoading();
      wx.showToast({ title: '操作成功', icon: 'success' });
      this.loadClassList();
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '操作失败', icon: 'none' });
      console.error('操作失败', e);
    }
  },

  onCancelConfirm() {
    this.setData({ showConfirm: false });
  },

  // 执行调课
  async doAdjustTime(card) {
    const newFullTime = `${this.data.newDate} ${this.data.newTime}:00`;
    const newDateObj = new Date(newFullTime);

    // 更新 class_instance
    await db.collection('class_instance').doc(card._id).update({
      data: {
        scheduledTime: db.serverDate({ offset: Math.floor((newDateObj.getTime() - Date.now()) / 1000) }),
        isAdjusted: true
      }
    });

    // 写入调整记录
    await db.collection('student_custom_time').add({
      data: {
        studentId: card.studentId,
        teacherId: card.teacherId,
        subject: card.subject,
        targetClassDate: card.scheduledTime,
        newFullTime: newFullTime,
        type: 'adjust',
        status: 'done',
        createTime: db.serverDate()
      }
    });
  },

  // 执行扣课
  async doDeductClass(card) {
    const dbRun = wx.cloud.database();

    // 1. 更新课程实例状态为 done
    await dbRun.collection('class_instance').doc(card._id).update({
      data: { status: 'done' }
    });

    // 2. 插入上课记录
    await dbRun.collection('class_record').add({
      data: {
        studentId: card.studentId,
        teacherId: card.teacherId,
        subject: card.subject,
        deductHour: 1,
        actualClassTime: db.serverDate(),
        settleStatus: false,
        createTime: db.serverDate()
      }
    });

    // 3. 减少剩余课时
    const { data: courses } = await dbRun.collection('student_course')
      .where({
        studentId: card.studentId,
        subject: card.subject
      }).get();

    if (courses.length > 0) {
      const course = courses[0];
      const newRemain = Math.max(0, (course.remainHour || 0) - 1);
      await dbRun.collection('student_course').doc(course._id).update({
        data: { remainHour: newRemain }
      });
    }
  },

  // 执行请假
  async doLeave(card) {
    // 1. 更新课程实例状态为 leave
    await db.collection('class_instance').doc(card._id).update({
      data: { status: 'leave' }
    });

    // 2. 写入请假记录
    await db.collection('student_custom_time').add({
      data: {
        studentId: card.studentId,
        teacherId: card.teacherId,
        subject: card.subject,
        targetClassDate: card.scheduledTime,
        newFullTime: '',
        type: 'leave',
        status: 'done',
        createTime: db.serverDate()
      }
    });
  }
});
