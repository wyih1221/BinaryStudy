import { format } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { Solar } from 'lunar-typescript'
import { Modal } from '../../components/Modal'
import styles from './CalendarPage.module.css'

export function Almanac({ date, onClose }: { date: Date; onClose: () => void }) {
  const lunar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()).getLunar()
  const facts = [
    ['纳音五行', lunar.getDayNaYin()],
    ['值神', lunar.getDayTianShen()],
    ['冲煞', lunar.getDayShengXiao() + '日冲' + lunar.getDayChongShengXiao() + ' · 煞' + lunar.getDaySha()],
    ['胎神', lunar.getDayPositionTai()],
  ]
  const details = [
    ['吉神宜趋', lunar.getDayJiShen().join('、')],
    ['凶神宜忌', lunar.getDayXiongSha().join('、')],
    ['诸神方位', '喜神' + lunar.getDayPositionXiDesc() + ' · 财神' + lunar.getDayPositionCaiDesc() + ' · 福神' + lunar.getDayPositionFuDesc()],
    ['建除十二神', lunar.getZhiXing() + '日'],
    ['彭祖百忌', lunar.getPengZuGan() + ' · ' + lunar.getPengZuZhi()],
    ['二十八星宿', lunar.getXiu() + lunar.getZheng() + lunar.getAnimal()],
  ]
  return (
    <Modal open wide title="黄历" onClose={onClose}>
      <div className={styles.almanac}>
        <div className={styles.almanacTop}>
          <header className={styles.almanacDate}>
            <time dateTime={format(date, 'yyyy-MM-dd')}>{format(date, 'yyyy 年 M 月 d 日 · EEEE', { locale: zhCN })}</time>
            <h3>{lunar.getMonthInChinese()}月{lunar.getDayInChinese()}</h3>
            <p>{lunar.getYearInGanZhi()}年〔{lunar.getYearShengXiao()}〕{lunar.getMonthInGanZhi()}月 {lunar.getDayInGanZhi()}日</p>
          </header>
          <dl className={styles.almanacFacts}>
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </div>
        <dl className={styles.almanacActivities}>
          <div><dt>宜</dt><dd>{lunar.getDayYi().join('、')}</dd></div>
          <div><dt>忌</dt><dd>{lunar.getDayJi().join('、')}</dd></div>
        </dl>
        <dl className={styles.almanacDetails}>
          {details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <section className={styles.almanacTimes}>
          <h4>时辰吉凶</h4>
          <div>{lunar.getTimes().slice(0, 12).map(hour => (
            <span key={hour.getGanZhi()}><b>{hour.getGanZhi()}</b><small data-luck={hour.getTianShenLuck()}>{hour.getTianShenLuck()}</small></span>
          ))}</div>
        </section>
      </div>
      <p className={styles.almanacNote}>传统历法资料，仅作民俗参考。</p>
    </Modal>
  )
}
