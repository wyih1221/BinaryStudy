import type { Question } from '../../data/types'

export interface TagGroup {
  subject: string
  values: string[]
}

export const SUBJECT_ORDER = ['数据结构', '计算机组成原理', '操作系统', '计算机网络']

const SYLLABUS_TAGS: Record<string, string[]> = {
  数据结构: [
    '复杂度分析', '顺序表', '链表', '栈', '入栈出栈序列', '中缀转后缀', '后序表达式求值',
    '队列', '二维数组', '特殊矩阵', 'KMP算法', '树的概念', '满二叉树', '完全二叉树',
    '二叉树存储', '二叉树遍历', '二叉树构建', '线索二叉树', '森林的概念', '树和二叉树的转换',
    '二叉树和森林的转换', '哈夫曼树', '哈夫曼编码', '前缀编码', '图表示树', '图的概念',
    '邻接矩阵', '邻接多重表', '图的遍历', '最小生成树', '最短路径', '拓扑排序', '关键路径',
    '数组查找', '二叉排序树', '平衡二叉树', 'B树', 'B+树', '散列表', '排序算法',
    '快速排序', '堆的概念', '归并排序', '外部排序', '败者树', '未分类',
  ],
  计算机组成原理: [
    '计算机体系结构', '计算机性能指标', '编译过程', '多处理机', '无符号数', '补码',
    '类型转换', '逻辑移位', '大小端', '数据对齐', 'IEEE浮点数表示', '浮点数加减',
    '运算电路', '差错控制', '存储器概念', '存储器地址', '主存容量的扩展', '访存过程',
    'cache概念', 'cache映射方式', 'cache写策略', 'TLB', '页表', '地址翻译',
    '虚拟页式管理', '缺页异常', '磁盘概念', '磁盘性能指标', 'RAID', '指令体系结构',
    '指令种类', '复杂和精简指令集', '操作码扩展编码', '指令寻址方式', '陷阱指令',
    '数据通路', '寄存器类型', '标志寄存器', '单周期处理器', '控制器种类', '微程序控制器',
    '指令执行指标', '流水线概念', '流水线冒险', '超流水线', '异常和中断', '中断屏蔽',
    '多级中断', '总线概念', '总线类型', '总线指标', '总线定时', '总线事务',
    'IO接口', 'IO方式', '中断IO', 'DMA', '未分类',
  ],
  操作系统: [
    '操作系统概念', '用户态和内核态', '系统调用', '异常和中断', '系统引导流程', '寄存器类型',
    '进程概念', '进程状态', '进程和线程', '用户级和内核级线程', '进程间通信',
    '处理机调度概念', '处理机调度算法', '调度指标', '同步原则', '进程的互斥',
    '软件互斥算法', '硬件互斥指令', '信号量', '管程', '死锁概念', '死锁产生的必要条件',
    '死锁的处理方法', '死锁预防', '银行家算法', '程序的链接', '内存管理方式',
    '动态分区分配', '段式内存管理', '虚拟页式管理', '页表', '地址翻译', '访存过程',
    '缺页异常', '页面置换算法', 'Belady异常', '页框分配和置换策略', '驻留集', '抖动',
    '内存映射文件', '文件物理结构', '目录', 'inode', '文件链接', '进程文件管理',
    '外存空间管理', '位图法', '虚拟文件系统', 'IO软件层次', '中断IO', 'DMA',
    '设备分配和回收', '缓冲区', 'SPOOLing', '磁盘概念', 'CHS地址', '磁盘格式化',
    '磁盘调度算法', '未分类',
  ],
  计算机网络: [
    'OSI模型', 'TCP/IP模型', '网络协议', '网络协议要素', '通信指标', '交换方式',
    '网络设备', '物理层接口特性', '传输介质', '编码方法', '调制方法', '奈奎斯特定理',
    '香农定理', '差错控制', 'ARQ协议', 'HDLC', '介质访问控制', '信道利用率',
    'CSMA/CD', 'CSMA/CD限制条件', 'CSMA/CA', 'CDMA', '以太网', 'MAC地址', '交换机',
    '数据报和虚电路', 'IP数据报分片', '网络号和主机号', '子网划分', '子网聚合',
    'ARP', 'ICMP', 'NAT', 'IPv6', '路由算法', '距离向量算法', '路由协议', '路由表',
    '路由器', '软件定义网络', 'UDP', 'TCP首部', 'TCP三次握手', 'TCP四次挥手',
    'TCP滑动窗口', 'TCP拥塞控制', '网络应用模型', 'DNS', 'FTP', '电子邮件', 'HTTP',
    'DHCP', '未分类',
  ],
}

const TAIL_TAGS = new Set(['未分类'])
const HIDDEN_TAGS = new Set(['综合应用题'])

function findCanonicalSubject(tag: string, rawSubject: string): string {
  if (SYLLABUS_TAGS[rawSubject]?.includes(tag)) return rawSubject
  for (const subj of SUBJECT_ORDER) {
    if (SYLLABUS_TAGS[subj]?.includes(tag)) return subj
  }
  return rawSubject
}

export function buildOrderedTagGroups(
  questions: Question[],
  subjects: string[],
  activeSubject: string,
  extract: (q: Question) => string[],
): TagGroup[] {
  const knownSubjects = subjects.filter((item) => item !== '全部')
  const orderedSubjects = activeSubject === '全部'
    ? [
        ...SUBJECT_ORDER.filter((subj) => knownSubjects.includes(subj)),
        ...knownSubjects.filter((subj) => !SUBJECT_ORDER.includes(subj)),
      ]
    : [activeSubject]

  const bySubject = new Map<string, Set<string>>()
  for (const subj of orderedSubjects) bySubject.set(subj, new Set())

  for (const q of questions) {
    for (const raw of extract(q)) {
      const tag = raw.trim()
      if (!tag || HIDDEN_TAGS.has(tag)) continue
      const targetSubject = findCanonicalSubject(tag, q.subject)
      if (activeSubject !== '全部' && targetSubject !== activeSubject) continue
      if (!bySubject.has(targetSubject)) bySubject.set(targetSubject, new Set())
      bySubject.get(targetSubject)!.add(tag)
    }
  }

  const groups: TagGroup[] = []
  for (const [subj, set] of bySubject) {
    if (set.size === 0) continue
    const order = SYLLABUS_TAGS[subj] ?? []
    const rank = new Map<string, number>()
    order.forEach((name, idx) => rank.set(name, idx))
    const fallbackIndex = [...set]
    const values = [...set].sort((a, b) => {
      const ra = rank.has(a) ? rank.get(a)! : (TAIL_TAGS.has(a) ? 10_000 : 5_000)
      const rb = rank.has(b) ? rank.get(b)! : (TAIL_TAGS.has(b) ? 10_000 : 5_000)
      if (ra !== rb) return ra - rb
      return fallbackIndex.indexOf(a) - fallbackIndex.indexOf(b)
    })
    groups.push({ subject: subj, values })
  }
  return groups
}
