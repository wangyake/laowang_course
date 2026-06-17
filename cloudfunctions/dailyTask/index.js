/**
 * 每日凌晨定时云函数
 * 兜底补齐未来4周缺失的课程实例
 * 在云开发-定时触发器设为 每天凌晨2:00 执行
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

exports.main = async (event, context) => {
  try {
    // 1. 查询所有有 defaultTime 配置的课程
    const { data: courses } = await db.collection('student_course')
      .where({
        defaultTime: _.neq(null),
        remainHour: _.gt(0)
      }).get();

    let totalCreated = 0;

    for (const course of courses) {
      if (!course.defaultTime || course.defaultTime.length === 0) continue;

      const now = new Date();
      const { studentId, subject, teacherId, defaultTime, _id: courseId } = course;

      // 查询已有待上课实例
      const { data: existing } = await db.collection('class_instance')
        .where({
          studentId,
          subject,
          status: 'pending',
          scheduledTime: _.gte(now)
        }).get();

      const existingSet = new Set();
      existing.forEach(e => {
        const d = new Date(e.scheduledTime);
        existingSet.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getDay()}-${d.getHours()}-${d.getMinutes()}`);
      });

      // 找到本周一
      const dayOfWeek = now.getDay();
      const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(now);
      monday.setDate(monday.getDate() + mondayOffset);
      monday.setHours(0, 0, 0, 0);

      const fourWeeksEnd = new Date(monday);
      fourWeeksEnd.setDate(fourWeeksEnd.getDate() + 28);
      fourWeeksEnd.setHours(23, 59, 59, 999);

      const batch = db.batch();
      let batchCount = 0;

      for (const dt of defaultTime) {
        const targetDay = new Date(monday);
        targetDay.setDate(targetDay.getDate() + (dt.dayOfWeek - 1));

        for (let w = 0; w < 4; w++) {
          const classDate = new Date(targetDay);
          classDate.setDate(classDate.getDate() + w * 7);

          if (classDate <= now) continue;

          const [hours, minutes] = dt.time.split(':').map(Number);
          classDate.setHours(hours, minutes, 0, 0);

          if (classDate < now || classDate > fourWeeksEnd) continue;

          const key = `${classDate.getFullYear()}-${classDate.getMonth()}-${classDate.getDate()}-${classDate.getDay()}-${classDate.getHours()}-${classDate.getMinutes()}`;
          if (existingSet.has(key)) continue;

          batch.add({
            collection: 'class_instance',
            data: {
              studentId,
              teacherId: teacherId || '',
              subject,
              courseId,
              scheduledTime: cloud.database().serverDate({
                offset: Math.floor((classDate.getTime() - Date.now()) / 1000)
              }),
              status: 'pending',
              isAdjusted: false,
              createTime: cloud.database().serverDate()
            }
          });
          batchCount++;
        }
      }

      if (batchCount > 0) {
        await batch.commit();
        totalCreated += batchCount;
      }
    }

    return {
      code: 0,
      msg: `每日兜底任务完成，共生成 ${totalCreated} 条课程`,
      totalCreated
    };
  } catch (e) {
    console.error(e);
    return { code: -1, msg: e.message };
  }
};
