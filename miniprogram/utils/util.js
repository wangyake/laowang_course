/**
 * 工具函数集合
 */

/** 格式化日期 YYYY-MM-DD HH:mm */
function formatTime(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  const Y = d.getFullYear();
  const M = padZero(d.getMonth() + 1);
  const D = padZero(d.getDate());
  const h = padZero(d.getHours());
  const m = padZero(d.getMinutes());
  return `${Y}-${M}-${D} ${h}:${m}`;
}

/** 格式化日期 YYYY-MM-DD */
function formatDate(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  const Y = d.getFullYear();
  const M = padZero(d.getMonth() + 1);
  const D = padZero(d.getDate());
  return `${Y}-${M}-${D}`;
}

/** 格式化时间 HH:mm */
function formatTimeOnly(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  return `${padZero(d.getHours())}:${padZero(d.getMinutes())}`;
}

/** 数字补零 */
function padZero(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** 获取星期几（中文） */
function getWeekDay(date) {
  const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return days[date.getDay()];
}

/** 根据 defaultTime 模板生成未来4周的上课实例 */
function generateClassInstances(studentCourse, startFrom = new Date()) {
  const { defaultTime, studentId, teacherId, subject, _id: courseId } = studentCourse;
  if (!defaultTime || defaultTime.length === 0) return [];

  const instances = [];
  // 找到本周一
  const now = new Date(startFrom);
  const dayOfWeek = now.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(monday.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);

  const fourWeeksLater = new Date(monday);
  fourWeeksLater.setDate(fourWeeksLater.getDate() + 28);

  for (const dt of defaultTime) {
    // dt格式: {dayOfWeek: 1-7(周一~周日), time: "HH:mm"}
    const targetDay = new Date(monday);
    targetDay.setDate(targetDay.getDate() + (dt.dayOfWeek - 1));

    // 生成未来4周该时间点
    for (let w = 0; w < 4; w++) {
      const classDate = new Date(targetDay);
      classDate.setDate(classDate.getDate() + w * 7);

      // 跳过已经过去的日期
      if (classDate <= now) continue;

      const [hours, minutes] = dt.time.split(':').map(Number);
      classDate.setHours(hours, minutes, 0, 0);

      if (classDate < now || classDate > fourWeeksLater) continue;

      instances.push({
        studentId,
        teacherId,
        subject,
        courseId,
        scheduledTime: classDate,
        status: 'pending', // pending | done | leave | cancelled
        isAdjusted: false,
        createTime: new Date()
      });
    }
  }

  // 按时间排序
  instances.sort((a, b) => a.scheduledTime - b.scheduledTime);
  return instances;
}

/** 获取未来4周的截止日期 */
function getFourWeeksEnd() {
  const d = new Date();
  d.setDate(d.getDate() + 28);
  d.setHours(23, 59, 59, 999);
  return d;
}

module.exports = {
  formatTime,
  formatDate,
  formatTimeOnly,
  getWeekDay,
  generateClassInstances,
  getFourWeeksEnd,
  padZero
};
