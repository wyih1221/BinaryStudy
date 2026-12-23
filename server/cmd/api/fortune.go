package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type fortuneAspects struct {
	Rhythm  string `json:"rhythm"`
	Focus   string `json:"focus"`
	Mindset string `json:"mindset"`
}

type fortuneLot struct {
	LotNo    int            `json:"lotNo"`
	Level    string         `json:"level"`
	Title    string         `json:"title"`
	Poem     []string       `json:"poem"`
	Summary  string         `json:"summary"`
	GoodFor  string         `json:"goodFor"`
	AvoidFor string         `json:"avoidFor"`
	Aspects  fortuneAspects `json:"aspects"`
}

type fortuneDraw struct {
	ID       int64          `json:"id"`
	Subject  string         `json:"subject"`
	Wish     string         `json:"wish"`
	LotNo    int            `json:"lotNo"`
	Level    string         `json:"level"`
	Title    string         `json:"title"`
	Poem     []string       `json:"poem"`
	Summary  string         `json:"summary"`
	GoodFor  string         `json:"goodFor"`
	AvoidFor string         `json:"avoidFor"`
	Aspects  fortuneAspects `json:"aspects"`
	DrawnAt  time.Time      `json:"drawnAt"`
}

type fortuneInput struct {
	Subject string `json:"subject"`
	Wish    string `json:"wish"`
}

type fortuneInputError string

func (err fortuneInputError) Error() string { return string(err) }

var fortuneLevels = map[string]bool{
	"上上签": true,
	"上签":  true,
	"中吉":  true,
	"中签":  true,
	"平签":  true,
	"下签":  true,
	"下下签": true,
}

const (
	firstLowFortuneLotNo = 29
	lowestFortuneLotNo   = 31
)

var fortuneCatalog = []fortuneLot{
	{
		LotNo: 1, Level: "上上签", Title: "登科破竹",
		Poem:     []string{"十年磨剑试新锋，", "落笔生花意气浓。", "莫问前路山几重，", "一鼓作气万难空。"},
		Summary:  "今日状态通透舒畅，思路清晰且行动力充足，适合把心里一直挂念的重要之事一气做成。",
		GoodFor:  "推进重要计划、集中攻克难点、收尾积压事项",
		AvoidFor: "犹豫拖延错过顺风节奏",
		Aspects:  fortuneAspects{Rhythm: "专注投入一段完整时间，再留出片刻歇息", Focus: "优先处理最重要、一直想完成的那件事", Mindset: "顺势而为，自信落笔，做完再细看一遍"},
	},
	{
		LotNo: 2, Level: "上上签", Title: "青云直上",
		Poem:     []string{"晨窗初透一缕光，", "旧事重思意自长。", "恰似春风吹墨暖，", "心定自然万事香。"},
		Summary:  "此前零散累积的心血正在连成整片风景，很多想不通的地方今天回头看会突然通透。",
		GoodFor:  "梳理近期思路、重启搁置已久的小计划",
		AvoidFor: "临时起意推翻重来、打乱既有步调",
		Aspects:  fortuneAspects{Rhythm: "上午理清脉络，下午顺手把事推进下去", Focus: "把原本分开的事情串起来找共同点", Mindset: "保持平常心，顺着定好的清单稳稳走"},
	},
	{
		LotNo: 3, Level: "上上签", Title: "双星映雪",
		Poem:     []string{"纸上行间皆有数，", "细处翻新即通途。", "莫道微芒难照夜，", "积石成山自不孤。"},
		Summary:  "今天在细节里藏着好消息，那些平时容易随手略过的小处会变得格外清晰可控。",
		GoodFor:  "逐项核对重要细节、修补容易忽略的小漏洞",
		AvoidFor: "只图大概不顾细节、敷衍跳过小事",
		Aspects:  fortuneAspects{Rhythm: "每完成一小步就停下来核对一次方向", Focus: "时间约定、数字核对与起止边界", Mindset: "不嫌小事琐碎，把每件小事做稳就是大赢"},
	},
	{
		LotNo: 4, Level: "上上签", Title: "春山可望",
		Poem:     []string{"风定湖平见远山，", "心无旁骛事不难。", "一签既出添底气，", "步步踏实过重关。"},
		Summary:  "整体运势平稳向上，精力集中且少受干扰，适合沉下心来完成一件需要耐心的事。",
		GoodFor:  "安静投入一件事、写一篇认真复盘的笔记",
		AvoidFor: "一边分心刷消息一边做事、频繁切来切去",
		Aspects:  fortuneAspects{Rhythm: "先清理桌面与通知，给自己留一段安静时段", Focus: "挑出今天最核心的一件事做深做透", Mindset: "少想远处的得失，把心放在眼前这一刻"},
	},
	{
		LotNo: 5, Level: "上签", Title: "渐入佳境",
		Poem:     []string{"行至中盘气自沉，", "千回百转见真金。", "莫急一时未尽意，", "慢火熬茶始得醇。"},
		Summary:  "今天属于越走越顺的类型，开头或许稍慢半拍，进入状态后会越来越稳妥。",
		GoodFor:  "由易入难循序推进、补齐未完成的小事",
		AvoidFor: "刚起步就给自己套上过重压力",
		Aspects:  fortuneAspects{Rhythm: "先用一件轻松小事热身，再处理重点", Focus: "保持稳健节奏与细节落实", Mindset: "允许起步慢一点，越到后面越有底气"},
	},
	{
		LotNo: 6, Level: "上签", Title: "厚积薄发",
		Poem:     []string{"久耕沃土待花期，", "日日寸进终有时。", "莫问他人行几里，", "自守节拍自成诗。"},
		Summary:  "前段时间的坚持快到兑现期了，按今天原定计划稳步推进就会看到清晰回报。",
		GoodFor:  "按日程与待办清单收尾本周事项",
		AvoidFor: "看别人节奏产生焦虑、熬夜硬撑",
		Aspects:  fortuneAspects{Rhythm: "保证充足睡眠，傍晚留出轻量回顾时间", Focus: "清掉积压未做的 1 项小待办", Mindset: "和昨天的自己比，比跟任何人比都重要"},
	},
	{
		LotNo: 7, Level: "上签", Title: "水到渠成",
		Poem:     []string{"山泉绕石自寻路，", "沧海行舟亦有渡。", "记取关键三两句，", "临事提笔不迷途。"},
		Summary:  "今天思路回想得很顺畅，适合把最核心的几条要点过一遍，心里自然有数。",
		GoodFor:  "梳理核心要点、把繁杂想法写到纸上",
		AvoidFor: "只在心里空想而不落笔整理",
		Aspects:  fortuneAspects{Rhythm: "短时回顾关键点，睡前再顺一遍安排", Focus: "事情最根本的前提与关键节点", Mindset: "抓牢核心锚点，其余细节自然能顺出来"},
	},
	{
		LotNo: 8, Level: "上签", Title: "风清月朗",
		Poem:     []string{"拨开浮云见明月，", "疑难之处有新解。", "他山之石可攻玉，", "换个视角自开阔。"},
		Summary:  "遇到卡住的事不妨换个角度或找人聊聊，今天很容易因为一句点拨而豁然开朗。",
		GoodFor:  "画草图理思路、换种方式处理卡点",
		AvoidFor: "在同一个死胡同里硬耗半天",
		Aspects:  fortuneAspects{Rhythm: "卡住超过十分钟先起身走走，回头再看", Focus: "跳出局部看全局结构", Mindset: "换条路走不是退缩，是找更省心的近路"},
	},
	{
		LotNo: 9, Level: "上签", Title: "笃行致远",
		Poem:     []string{"案头灯光伴微凉，", "一笔一划写端详。", "不贪速成求扎实，", "来日所行自有光。"},
		Summary:  "踏实落笔会带来实实在在的安心感，把每一步写清楚、理明白，心里就不慌。",
		GoodFor:  "把待办写成清晰步骤、认真做好当下这一项",
		AvoidFor: "图省事跳步、同时应付太多杂事",
		Aspects:  fortuneAspects{Rhythm: "放慢一点节奏，力求一次做稳不返工", Focus: "每一步的条理与收尾质量", Mindset: "认真对待手头小事，本身就是底气"},
	},
	{
		LotNo: 10, Level: "上签", Title: "柳暗花明",
		Poem:     []string{"前村山重疑无路，", "转过弯来见平芜。", "旧忧清零心自轻，", "轻装再赴下一程。"},
		Summary:  "今天很适合清理积压的旧账或未了心事，把搁置的事解决一件，整个人会轻松很多。",
		GoodFor:  "清理待办旧项、给拖延已久的小事画句号",
		AvoidFor: "一边逃避旧事一边不断揽新事",
		Aspects:  fortuneAspects{Rhythm: "先清一件拖了最久的小事，再开启新计划", Focus: "过去反复卡住自己的那一环", Mindset: "解决一件旧麻烦，比新开十个头更痛快"},
	},
	{
		LotNo: 11, Level: "上签", Title: "锦囊有策",
		Poem:     []string{"临事岂能无良谋，", "先分轻重再回头。", "舍得难处留余地，", "全盘稳妥才是优。"},
		Summary:  "先分清轻重缓急比蛮干更重要。今天适合安排好时间边界，把精力花在最值当的地方。",
		GoodFor:  "列出优先次序、按时间段推进要事",
		AvoidFor: "在小事上耗尽全部耐心和体力",
		Aspects:  fortuneAspects{Rhythm: "给要做的事设定清晰的起止时间", Focus: "投入产出最高的那几件核心事项", Mindset: "懂得取舍，才能把真正重要的事稳稳拿下"},
	},
	{
		LotNo: 12, Level: "中吉", Title: "稳步前行",
		Poem:     []string{"步履不疾亦不迟，", "恰如春雨润新枝。", "今日所期今日毕，", "明朝自会添新知。"},
		Summary:  "没有大起大落，是一切安稳顺遂的好日子。按原本的步调完成手头之事便是好收获。",
		GoodFor:  "按部就班完成日常计划、散步透气、整理桌面",
		AvoidFor: "临时起意给自己加过高期望",
		Aspects:  fortuneAspects{Rhythm: "作息规律，忙完记得留时间放松", Focus: "把今天原本定好的小目标稳稳收尾", Mindset: "平平淡淡的推进，日积月累最见功夫"},
	},
	{
		LotNo: 13, Level: "中吉", Title: "温故知新",
		Poem:     []string{"旧卷翻来墨犹新，", "当时未解今始明。", "莫嫌重复无新意，", "熟到极处自通灵。"},
		Summary:  "今天适合回头整理看过的东西与记过的笔记，常能从熟悉之处翻出新的启发。",
		GoodFor:  "翻看旧笔记与笔记、梳理已有积累",
		AvoidFor: "一口气往日程里塞满陌生的重活",
		Aspects:  fortuneAspects{Rhythm: "七分回顾整理，三分尝试新内容", Focus: "以前做过或看过但还没完全吃透的部分", Mindset: "把七分熟变成十分熟，心里最踏实"},
	},
	{
		LotNo: 14, Level: "中吉", Title: "晨钟微醒",
		Poem:     []string{"早起推窗风微凉，", "清醒一刻胜千行。", "莫待日暮方动手，", "趁早落笔少慌忙。"},
		Summary:  "越早开始越占主动。如果拖到晚上再动手，精力容易打折，趁精神好先把硬骨头啃了。",
		GoodFor:  "趁清醒先处理最花心思的核心任务",
		AvoidFor: "把要紧事一直拖到临睡前",
		Aspects:  fortuneAspects{Rhythm: "先难后易，头脑最清时先做重要决定", Focus: "最容易一拖再拖的那一件事", Mindset: "先开个五分钟的头，阻力就消了一半"},
	},
	{
		LotNo: 15, Level: "中吉", Title: "静水深流",
		Poem:     []string{"喧嚣不入小书房，", "一盏茶烟伴晴光。", "少看热闹多自省，", "自有清气满行囊。"},
		Summary:  "远离外界杂音能帮你守住心神，今天适合独自安静做好自己的事，少受无关比较影响。",
		GoodFor:  "静音独处、专注做事、认真喝杯热茶",
		AvoidFor: "反复刷他人动态、被别人的节奏带偏",
		Aspects:  fortuneAspects{Rhythm: "减少消息打扰，守护一段完整个人时间", Focus: "自己内心的真实感受与当前进度", Mindset: "安静扎根的时候，不必急着向谁证明"},
	},
	{
		LotNo: 16, Level: "中吉", Title: "轻舟已过",
		Poem:     []string{"昨夜风急今日休，", "且放行囊上轻舟。", "前事已过不必念，", "抬眼新程在前方。"},
		Summary:  "哪怕前两天有些疲惫或节奏乱了，今天也是重新对齐步调的好起点，别被自责绊住。",
		GoodFor:  "精简近期计划、洗个热水澡轻装重启",
		AvoidFor: "因为昨天没做好而继续消沉一整天",
		Aspects:  fortuneAspects{Rhythm: "删掉不切实际的清单，只留最要紧的三件", Focus: "今天就能立刻完成的小闭环", Mindset: "任何时候重新整理步调都不晚"},
	},
	{
		LotNo: 17, Level: "中吉", Title: "采菊东篱",
		Poem:     []string{"小憩片刻再前行，", "松紧相宜方长久。", "莫把弓弦拉太满，", "留得精神看后头。"},
		Summary:  "今天很需要劳逸结合，硬撑并不会让事情变好，适当散步或午休反而能让状态翻倍。",
		GoodFor:  "短休放松、整理房间、晒晒太阳或散步",
		AvoidFor: "连续几小时不喝水不起身地硬熬",
		Aspects:  fortuneAspects{Rhythm: "忙碌四十分钟记得起身活动五分钟", Focus: "照顾好精力比单纯拉长耗时更重要", Mindset: "会休息的人，才能安稳走得更远"},
	},
	{
		LotNo: 18, Level: "中签", Title: "稳中求细",
		Poem:     []string{"波澜微起莫惊慌，", "细看前因莫匆忙。", "一处看漏多费力，", "多留一分自安康。"},
		Summary:  "今天容易因为求快而漏掉关键细节，做事放慢半拍、多核对一遍反而更省心。",
		GoodFor:  "核对细节与约定时间、放慢节奏稳妥处理",
		AvoidFor: "看个大概就急着下结论",
		Aspects:  fortuneAspects{Rhythm: "先做顺手熟悉的事，稳住今天的心气", Focus: "容易忽略的边界条件、时间与数字", Mindset: "慢一点看清全局，反而省下后面返工时间"},
	},
	{
		LotNo: 19, Level: "中签", Title: "微云遮月",
		Poem:     []string{"偶有疲倦勿强求，", "先做顺手解心忧。", "莫因一事困半日，", "留到明朝再回头。"},
		Summary:  "思路偶有卡顿很正常，遇到绕不过去的烦心事先放一放，别让一件事毁掉一整天的好心情。",
		GoodFor:  "先完成顺手小事、听歌散心转换气氛",
		AvoidFor: "和一道卡点硬耗到精力枯竭",
		Aspects:  fortuneAspects{Rhythm: "卡壳时就先换一件轻松任务缓一缓", Focus: "守住今天基本盘，不让小插曲蔓延", Mindset: "状态偶尔波动再正常不过，明天会更好"},
	},
	{
		LotNo: 20, Level: "中签", Title: "谨言慎行",
		Poem:     []string{"一步走急易生偏，", "关键之处多留心。", "行行对齐步步查，", "平平稳稳过小关。"},
		Summary:  "今天处理数字、文书、沟通或约定时容易出现小疏漏，重要决定写下来核对一遍更稳妥。",
		GoodFor:  "分步记录要点、发消息前再读一遍",
		AvoidFor: "仅凭第一印象匆忙回复或确认",
		Aspects:  fortuneAspects{Rhythm: "关键事情做完多留三十秒复查一遍", Focus: "细节核对、表达准确与时间确认", Mindset: "多一份细心，就少十分不必要的麻烦"},
	},
	{
		LotNo: 21, Level: "中签", Title: "先抑后扬",
		Poem:     []string{"起手微涩不足奇，", "多行几步气自齐。", "守得云开见晴日，", "后半程里占先机。"},
		Summary:  "刚开始进入状态时可能有点沉重，熬过前十几二十分钟的启动阻力，后面就会顺畅很多。",
		GoodFor:  "用最简单的热身小事开启今天的节奏",
		AvoidFor: "刚开头觉得提不起劲就直接放弃",
		Aspects:  fortuneAspects{Rhythm: "用十分钟低门槛动作帮自己热身启动", Focus: "只管先把眼前第一小步做完", Mindset: "开头总有点摩擦力，动起来就顺了"},
	},
	{
		LotNo: 22, Level: "中签", Title: "补齐短板",
		Poem:     []string{"木桶盛水看短板，", "补上一块便周全。", "不避小难敢直面，", "日后方能少遗憾。"},
		Summary:  "今天别只挑轻松顺手的事做，真正能让你更安心的，是把一直不想碰的那一件处理掉。",
		GoodFor:  "直面平时容易回避的小弱项或待办",
		AvoidFor: "一直躲在舒适区里用忙碌自我安慰",
		Aspects:  fortuneAspects{Rhythm: "分出一段好精力给最需要补齐的一环", Focus: "平时最容易绕开或拖延的那处", Mindset: "现在把短板补上，后面就少一桩牵挂"},
	},
	{
		LotNo: 23, Level: "中签", Title: "守正出奇",
		Poem:     []string{"根基不牢难远行，", "莫追巧法忘初心。", "把事理顺再求快，", "正途从来胜偏门。"},
		Summary:  "相比追求一时的捷径或花哨技巧，把最基本的规矩和日常做好在今天更有把握。",
		GoodFor:  "回归基本功、按最稳妥的办法办事",
		AvoidFor: "轻信取巧套路、忽略本来该走的流程",
		Aspects:  fortuneAspects{Rhythm: "对照最基本的要求检查一遍有没有漏项", Focus: "最基础也最扎实的那几步", Mindset: "稳稳把基本功做好，结果通常不会差"},
	},
	{
		LotNo: 24, Level: "平签", Title: "休养生息",
		Poem:     []string{"弦紧易折弓需松，", "偶作停顿非虚空。", "养足精神明朝用，", "不争一夕一时功。"},
		Summary:  "今天身心能量偏低，强行硬扛只会徒增疲惫。降低对今天的要求，照顾好自己最重要。",
		GoodFor:  "轻量收尾、早点洗漱休息、好好吃顿饭",
		AvoidFor: "熬夜透支、因为累了还责怪自己",
		Aspects:  fortuneAspects{Rhythm: "做完一件核心小事就收工，早睡半小时", Focus: "保持节奏不断档，不求贪多", Mindset: "休息也是生活与计划里正经的一环"},
	},
	{
		LotNo: 25, Level: "平签", Title: "去繁就简",
		Poem:     []string{"千头万绪难一次，", "先挑一件动手做。", "做完小事定心神，", "杂念消散自清明。"},
		Summary:  "心里事情太多时容易大脑发沉，今天适合做减法：挑出最关键的一件，做完再谈其他。",
		GoodFor:  "删减多余待办、一次只专心做一件事",
		AvoidFor: "同时摊开一堆计划来回焦虑",
		Aspects:  fortuneAspects{Rhythm: "桌面与屏幕只保留眼前正在用的那一项", Focus: "单一明确、今天就能落地的微小目标", Mindset: "完成一件具体小事，胜过空想十件大事"},
	},
	{
		LotNo: 26, Level: "平签", Title: "韬光养晦",
		Poem:     []string{"竹在土中先扎根，", "三年不动一朝伸。", "莫忧此刻未见果，", "每分积累皆留痕。"},
		Summary:  "很多努力暂时看不出明显水花很正常，成长常常滞后于付出。继续安静把日子过稳就好。",
		GoodFor:  "保持日常好习惯、安静打磨基本功",
		AvoidFor: "才付出几天就急着追问为什么没变化",
		Aspects:  fortuneAspects{Rhythm: "按固定步调推进，不因短期起伏灰心", Focus: "每天坚持做的那几件基础小事", Mindset: "看不见的根系扎得越深，后面长得越稳"},
	},
	{
		LotNo: 27, Level: "平签", Title: "退一步明",
		Poem:     []string{"当局往往易迷局，", "抽身半步看全盘。", "记笔心情理思路，", "明日再行心自宽。"},
		Summary:  "如果觉得最近过得有点乱，停下来花十五分钟写写心事、理理方向，比低头盲冲更划算。",
		GoodFor:  "写一篇笔记整理心情、微调接下来安排",
		AvoidFor: "用无意义的忙碌掩盖内心的慌乱",
		Aspects:  fortuneAspects{Rhythm: "留十五分钟静心复盘这几天的得失", Focus: "真正让自己感到耗神的原因是什么", Mindset: "停下来校准方向，是为了走得更安稳"},
	},
	{
		LotNo: 28, Level: "平签", Title: "心平气和",
		Poem:     []string{"签文原是心头镜，", "顺逆皆由心境生。", "今日无风亦无浪，", "安稳度日便是晴。"},
		Summary:  "平静本身就是难得的好运。不必等所谓完美契机，照顾好眼前的饮食起居与小事就很好。",
		GoodFor:  "散步放空、早点休息、安稳做完一件小事",
		AvoidFor: "自己和自己较劲、过度担忧未知的事",
		Aspects:  fortuneAspects{Rhythm: "按平常的步调生活与做事，不急不躁", Focus: "眼下正在面对的这一刻与这一件事", Mindset: "签只是温柔提醒，真正的安心来自脚踏实地"},
	},
	{
		LotNo: firstLowFortuneLotNo, Level: "下签", Title: "缓步过桥",
		Poem:     []string{"溪急桥窄且徐行，", "石滑先寻落脚平。", "不必争来半步快，", "稳过一程见路明。"},
		Summary:  "手头的事可能卡在一个不起眼的环节。先找出哪里没想通，再从能确认的一步做起。",
		GoodFor:  "拆小任务、检查条件、向熟悉的人请教",
		AvoidFor: "在同一个卡点上反复硬撑",
		Aspects:  fortuneAspects{Rhythm: "把长任务拆成两个短回合", Focus: "先确认最影响进度的那个细节", Mindset: "慢一点，给自己留出重新判断的空间"},
	},
	{
		LotNo: firstLowFortuneLotNo + 1, Level: "下签", Title: "回灯照路",
		Poem:     []string{"行到岔头雾未开，", "且提旧灯照归来。", "回看两步寻标记，", "辨得方向再登台。"},
		Summary:  "如果越做越乱，先回看已经完成的部分。理清原本的目标，下一步会更容易选。",
		GoodFor:  "回顾旧笔记、重排优先级、补上遗漏的步骤",
		AvoidFor: "没理清方向就同时开几件新事",
		Aspects:  fortuneAspects{Rhythm: "给复盘留十分钟，再决定从哪继续", Focus: "找出原计划里最需要调整的一步", Mindset: "回头检查也是在往前走"},
	},
	{
		LotNo: lowestFortuneLotNo, Level: "下下签", Title: "风雨暂歇",
		Poem:     []string{"风急不宜催远舟，", "且寻一岸系船头。", "待得雨收看水势，", "再随晴日慢行舟。"},
		Summary:  "状态不顺时，可以先停一停。把最要紧的一件小事处理好，给自己留一点休息时间。",
		GoodFor:  "减少待办、早点休息、把难题记下来明天再看",
		AvoidFor: "为补进度熬夜，或在疲惫时匆忙做决定",
		Aspects:  fortuneAspects{Rhythm: "先歇一会儿，再用一小段时间收尾", Focus: "选一件今天能做完的小事", Mindset: "签文只是个游戏，今天的状态不会决定最后的结果"},
	},
}

func fortuneRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/fortune/draws", fortuneEndpoint(db, secret, http.StatusOK, fortuneList))
	router.POST("/api/fortune/draws", fortuneEndpoint(db, secret, http.StatusCreated, fortuneCreate))
	router.DELETE("/api/fortune/draws/:id", auditAssistantBusinessWrite("fortune_draw", "delete", fortuneEndpoint(db, secret, http.StatusOK, fortuneDelete)))
}

func fortuneEndpoint(db *sql.DB, secret []byte, status int, action diaryAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
		defer cancel()
		var active int
		err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				unauthorized(c)
			} else {
				fortuneFailure(c, err)
			}
			return
		}
		data, err := action(c, ctx, db, owner)
		if err != nil {
			fortuneFailure(c, err)
			return
		}
		if c.Writer.Written() {
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func fortuneFailure(c *gin.Context, err error) {
	var inputErr fortuneInputError
	switch {
	case errors.As(err, &inputErr):
		c.JSON(http.StatusBadRequest, response{Code: 40001, Message: inputErr.Error()})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "抽签记录不存在"})
	default:
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "抽签操作失败，请稍后重试"})
	}
}

func validateFortuneInput(input fortuneInput) (string, string, error) {
	subject := strings.TrimSpace(input.Subject)
	wish := strings.TrimSpace(input.Wish)
	if wish == "" {
		wish = subject
	}
	if wish == "" {
		return "", "", fortuneInputError("先写下你的所求，比如「高数」")
	}
	if utf8.RuneCountInString(subject) > 40 {
		return "", "", fortuneInputError("祈愿方向最多 40 个字")
	}
	if utf8.RuneCountInString(wish) > 80 {
		return "", "", fortuneInputError("所求内容最多 80 个字")
	}
	return subject, wish, nil
}

func pickFortuneLot() (fortuneLot, error) {
	roll, err := rand.Int(rand.Reader, big.NewInt(100))
	if err != nil {
		return fortuneLot{}, err
	}
	// 下下签 1%，下签 4%，其余 95% 在原有签文中均匀抽取。
	candidates := fortuneCatalog[:firstLowFortuneLotNo-1]
	switch {
	case roll.Int64() == 0:
		return fortuneCatalog[lowestFortuneLotNo-1], nil
	case roll.Int64() < 5:
		candidates = fortuneCatalog[firstLowFortuneLotNo-1 : lowestFortuneLotNo-1]
	}
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(candidates))))
	if err != nil {
		return fortuneLot{}, err
	}
	return candidates[n.Int64()], nil
}

func findFortuneLot(lotNo int) fortuneLot {
	if lotNo >= 1 && lotNo <= len(fortuneCatalog) {
		return fortuneCatalog[lotNo-1]
	}
	return fortuneCatalog[0]
}

func fortuneDrawFromRow(id int64, subject, wish string, lotNo int, drawnAt time.Time) fortuneDraw {
	lot := findFortuneLot(lotNo)
	return fortuneDraw{
		ID:       id,
		Subject:  subject,
		Wish:     wish,
		LotNo:    lot.LotNo,
		Level:    lot.Level,
		Title:    lot.Title,
		Poem:     lot.Poem,
		Summary:  lot.Summary,
		GoodFor:  lot.GoodFor,
		AvoidFor: lot.AvoidFor,
		Aspects:  lot.Aspects,
		DrawnAt:  drawnAt.UTC(),
	}
}

func fortuneList(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	page := 1
	if raw := strings.TrimSpace(c.Query("page")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			return nil, fortuneInputError("页码不对")
		}
		page = parsed
	}
	pageSize := 10
	if raw := strings.TrimSpace(c.Query("pageSize")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 50 {
			return nil, fortuneInputError("每页条数需在 1 到 50 之间")
		}
		pageSize = parsed
	}
	level := strings.TrimSpace(c.Query("level"))
	if level != "" && !fortuneLevels[level] {
		return nil, fortuneInputError("签位筛选不对")
	}
	keyword := strings.TrimSpace(c.Query("keyword"))

	var totalAll int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=?", owner).Scan(&totalAll); err != nil {
		return nil, err
	}

	where := " WHERE owner_id=?"
	args := []any{owner}
	if level != "" {
		where += " AND lot_level=?"
		args = append(args, level)
	}
	if keyword != "" {
		where += " AND (INSTR(wish, ?)>0 OR INSTR(subject, ?)>0 OR INSTR(lot_title, ?)>0)"
		args = append(args, keyword, keyword, keyword)
	}

	var total int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw"+where, args...).Scan(&total); err != nil {
		return nil, err
	}

	offset := (page - 1) * pageSize
	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := db.QueryContext(ctx, "SELECT id,subject,wish,lot_no,drawn_at FROM fortune_draw"+where+" ORDER BY drawn_at DESC, id DESC LIMIT ? OFFSET ?", queryArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]fortuneDraw, 0, pageSize)
	for rows.Next() {
		var id int64
		var subject, wish string
		var lotNo int
		var drawnAt time.Time
		if err := rows.Scan(&id, &subject, &wish, &lotNo, &drawnAt); err != nil {
			return nil, err
		}
		items = append(items, fortuneDrawFromRow(id, subject, wish, lotNo, drawnAt))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return gin.H{
		"items":    items,
		"total":    total,
		"totalAll": totalAll,
		"page":     page,
		"pageSize": pageSize,
		"hasMore":  offset+len(items) < total,
	}, nil
}

func fortuneCreate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)
	var input fortuneInput
	if err := c.ShouldBindJSON(&input); err != nil {
		return nil, fortuneInputError("请检查提交内容")
	}
	subject, wish, err := validateFortuneInput(input)
	if err != nil {
		return nil, err
	}
	lot, err := pickFortuneLot()
	if err != nil {
		return nil, err
	}

	result, err := db.ExecContext(ctx,
		"INSERT INTO fortune_draw (owner_id,subject,wish,lot_no,lot_level,lot_title,drawn_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))",
		owner, subject, wish, lot.LotNo, lot.Level, lot.Title,
	)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}

	var drawnAt time.Time
	if err := db.QueryRowContext(ctx, "SELECT drawn_at FROM fortune_draw WHERE id=? AND owner_id=?", id, owner).Scan(&drawnAt); err != nil {
		return nil, err
	}
	var totalAll int
	if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM fortune_draw WHERE owner_id=?", owner).Scan(&totalAll); err != nil {
		return nil, err
	}

	return gin.H{
		"draw":     fortuneDrawFromRow(id, subject, wish, lot.LotNo, drawnAt),
		"totalAll": totalAll,
	}, nil
}

func fortuneDelete(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		return nil, sql.ErrNoRows
	}
	result, err := db.ExecContext(ctx, "DELETE FROM fortune_draw WHERE id=? AND owner_id=?", id, owner)
	if err != nil {
		return nil, err
	}
	if changed, _ := result.RowsAffected(); changed == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"id": id}, nil
}
