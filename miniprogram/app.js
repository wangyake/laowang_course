App({
  onLaunch: function () {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    } else {
      wx.cloud.init({
        env: wx.cloud.DYNAMIC_CURRENT_ENV,
        traceUser: true,
      });
    }
    this.initDB();
  },

  async initDB() {
    try {
      const db = wx.cloud.database();
      // 检查是否已有老师数据，若无则初始化科目预设老师占位
      const { total } = await db.collection('teacher').count();
      if (total === 0) {
        const subjects = ['高三数学', '高三英语', '高三物理', '高三生物'];
        await Promise.all(subjects.map((s, i) =>
          db.collection('teacher').add({
            data: { name: `请修改-${s}老师`, phone: '', remark: s, sort: i, createTime: db.serverDate() }
          })
        ));
      }
    } catch (e) {
      console.log('首次初始化或数据库未创建', e);
    }
  },

  globalData: {
    subjects: ['高三数学', '高三英语', '高三物理', '高三生物']
  }
});
