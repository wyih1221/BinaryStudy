import { HolidayUtil, Solar } from 'lunar-typescript'

export interface DayInfo {
  /** 农历日：初一显示月份，其余显示「廿八」 */
  lunar: string
  /** 需要替换农历日显示的标签：节气优先，其次是节日 */
  label?: string
  tone?: 'jieqi' | 'festival'
  /** 法定节假日调休标记 */
  rest?: '休' | '班'
}

const cache = new Map<string, DayInfo>()

/** 农历、节气、节日与调休，按日期缓存（一年 500 次换算约 20ms） */
export function dayInfo(date: Date): DayInfo {
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  const hit = cache.get(key)
  if (hit) return hit

  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const solar = Solar.fromYmd(year, month, day)
  const lunar = solar.getLunar()

  const jieqi = lunar.getJieQi()
  const solarFestival = solar.getFestivals()
  const lunarFestival = lunar.getFestivals()
  const festival = solarFestival[0] ?? lunarFestival[0]

  const info: DayInfo = {
    lunar: lunar.getDay() === 1 ? `${lunar.getMonthInChinese()}月` : lunar.getDayInChinese(),
  }

  if (jieqi) {
    info.label = jieqi
    info.tone = 'jieqi'
  } else if (festival) {
    // 元旦节→元旦、端午节→端午，但「春节」本身就是两个字的专名，不能再剪
    const short = festival.length > 2 && festival.endsWith('节') ? festival.slice(0, -1) : festival
    // 格子里放不下「全国中小学生安全教育日」这类纪念日，超过四个字就留着农历日
    if (short.length <= 4) {
      info.label = short
      info.tone = 'festival'
    }
  }

  const holiday = HolidayUtil.getHoliday(year, month, day)
  if (holiday) info.rest = holiday.isWork() ? '班' : '休'

  cache.set(key, info)
  return info
}

/** 干支纪年与生肖，用在年视图标题 */
export function yearInfo(year: number): string {
  const lunar = Solar.fromYmd(year, 6, 1).getLunar()
  return `${lunar.getYearInGanZhi()}${lunar.getYearShengXiao()}年`
}
