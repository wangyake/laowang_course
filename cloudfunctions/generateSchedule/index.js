/**
 * 生成课表云函数
 * 在学生充值后调用，根据该科目的默认时间模板生成未来4周上课实例
 * 传入参数：{ studentId, subject, teacherId }
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

exports.main = async (event, context) => {
  const { studentId, subject, teacherId } = event;

  if (!studentId || !subject) {
    return { code: -1, msg: '参数不完整' };
  }

  try {
    // 查询 student_course
    const { data: courses } = await db.collection('student_course')
      .where({ studentId, subject }).get();

    if (courses.length === 0) {
      return { code: -1, msg: '未找到课程配置' };
    }

    const course = courses[0];
    const defaultTime = course.defaultTime;
    if (!defaultTime || defaultTime.length === 0) {
      return { code: -1, msg: '未配置默认时间' };
    }

    // 查询已有待上课实例，避免重复生成
    const now = new Date();
    const { data: existing } = await db.collection('class_instance')
      .where({
        studentId,
        subject,
        status: 'pending',
        scheduledTime: _.gte(now)
      }).get();

    const existingTimes = new Set(existing.map(e => {
      const d = new Date(e.scheduledTime);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}-${d.getMinutes()}`;
    }));

    // 找到本周一
    const dayOfWeek = now.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(now);
    monday.setDate(monday.getDate() + mondayOffset);
    monday.setHours(0, 0, 0, 0);

    // 未来4周截止
    const fourWeeksEnd = new Date(monday);
    fourWeeksEnd.setDate(fourWeeksEnd.getDate() + 28);
    fourWeeksEnd.setHours(23, 59, 59, 999);

    const batch = db.batch();
    let count = 0;

    for (const dt of defaultTime) {
      const targetDay = new Date(monday);
      targetDay.setDate(targetDay.getDate() + (dt.dayOfWeek - 1));

      for (let w = 0; w < 4; w++) {
        const classDate = new Date(targetDay);
        classDate.setDate(classDate.getDate() + w * 7);

        // 跳过已过去的时间
        if (classDate <= now) continue;

        const [hours, minutes] = dt.time.split(':').map(Number);
        classDate.setHours(hours, minutes, 0, 0);

        if (classDate < now || classDate > fourWeeksEnd) continue;

        const key = `${classDate.getFullYear()}-${classDate.getMonth()}-${classDate.getDate()}-${classDate.getHours()}-${classDate.getMinutes()}`;
        if (existingTimes.has(key)) continue; // 避免重复

        batch.add({
          collection: 'class_instance',
          data: {
            studentId,
            teacherId: teacherId || course.teacherId || '',
            subject,
            courseId: course._id,
            scheduledTime: cloud.database().serverDate({
              offset: Math.floor((classDate.getTime() - Date.now()) / 1000)
            }),
            status: 'pending',
            isAdjusted: false,
            createTime: cloud.database().serverDate()
          }
        });
        count++;
      }
    }

    if (count > 0) {
      await batch.commit();
    }

    return { code: 0, msg: '成功生成 ' + count + ' 条课程', count };
  } catch (e) {
    console.error(e);
    return { code: -1, msg: e.message };
  }
};
