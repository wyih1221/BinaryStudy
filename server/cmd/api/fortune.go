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
}

var fortuneCatalog = []fortuneLot{
	{
		LotNo: 1, Level: "上上签", Title: "登科破竹",
		Poem:     []string{"十年磨剑试新锋，", "笔落纸间自生风。", "莫问前路山几重，", "一鼓作气万难空。"},
		Summary:  "今日手感极佳，理解力与反应速度都在高位，适合整套限时刷题或攻克一直绕着走的压轴模块。",
		GoodFor:  "整套限时模考、攻克压轴题、复盘高频考点",
		AvoidFor: "反复翻看已经滚瓜烂熟的入门概念",
		Aspects:  fortuneAspects{Rhythm: "连续专注 50 分钟再休息 10 分钟，效率最高", Focus: "优先拿分值大、思路连贯的综合大题", Mindset: "稳中带锐，写完先自己验算一遍再对答案"},
	},
	{
		LotNo: 2, Level: "上上签", Title: "青云直上",
		Poem:     []string{"晨窗初透一缕光，", "旧题重读意自长。", "恰似春风吹墨暖，", "心定自然笔生香。"},
		Summary:  "此前积累的零散知识正在串成整张网，很多卡住的地方今天回头看会突然通透。",
		GoodFor:  "串联跨章节思维导图、重做近两周错题",
		AvoidFor: "临时起意换新教辅、打乱既有计划",
		Aspects:  fortuneAspects{Rhythm: "上午做记忆与框架梳理，下午做推导题", Focus: "把相似概念摆在一起对比异同", Mindset: "保持平常心，顺着既定清单推进即可"},
	},
	{
		LotNo: 3, Level: "上上签", Title: "双星映雪",
		Poem:     []string{"纸上行间皆有数，", "错处翻新即通途。", "莫道微芒难照夜，", "积石成山自不孤。"},
		Summary:  "今天特别适合在细节里捡分，那些平时容易粗心丢掉的小分点会变得格外清楚。",
		GoodFor:  "逐题核对计算步骤、整理易错边界条件",
		AvoidFor: "只看思路不动笔、跳过基础选择题",
		Aspects:  fortuneAspects{Rhythm: "每做 10 题停下来做一次错因归类", Focus: "边界条件、单位换算与符号正负", Mindset: "不嫌题目简单，拿稳基础分就是大赢"},
	},
	{
		LotNo: 4, Level: "上上签", Title: "春山可望",
		Poem:     []string{"风定湖平见远山，", "心无旁骛事不难。", "一签既出添底气，", "步步踏实过重关。"},
		Summary:  "整体运势平稳向上，精力集中且抗干扰能力强，适合处理需要长时间耐心推导的任务。",
		GoodFor:  "精读真题解析、写完整篇手账复盘",
		AvoidFor: "边刷手机边背书、频繁切换科目",
		Aspects:  fortuneAspects{Rhythm: "先清理桌面与通知，开启两轮番茄钟", Focus: "挑一门主科做深度突破", Mindset: "少想结果，把注意力放在眼前这一题"},
	},
	{
		LotNo: 5, Level: "上签", Title: "渐入佳境",
		Poem:     []string{"行至中盘气自沉，", "千回百转见真金。", "莫急一时未尽意，", "慢火熬茶始得醇。"},
		Summary:  "状态属于越写越顺的类型，前几道可能稍慢热，做完热身题后准确率会明显走高。",
		GoodFor:  "先易后难阶梯刷题、补齐薄弱章节",
		AvoidFor: "刚坐下就拿最难真题当头一棒",
		Aspects:  fortuneAspects{Rhythm: "前 15 分钟做 5 道熟题找手感", Focus: "中档题的解题模板与得分步骤", Mindset: "允许起步慢半拍，越往后越稳"},
	},
	{
		LotNo: 6, Level: "上签", Title: "厚积薄发",
		Poem:     []string{"久耕沃土待花期，", "日日寸进终有时。", "莫问他人行几里，", "自守节拍自成诗。"},
		Summary:  "前段时间的坚持快到兑现期了，按今天原定计划完成任务就会看到清晰回报。",
		GoodFor:  "按课表与待办清单收尾本周任务",
		AvoidFor: "看别人进度焦虑、盲目加量熬夜",
		Aspects:  fortuneAspects{Rhythm: "保证充足睡眠，傍晚做轻量回顾", Focus: "清掉积压未做的 1 项小任务", Mindset: "和昨天的自己比，比跟任何人比都重要"},
	},
	{
		LotNo: 7, Level: "上签", Title: "水到渠成",
		Poem:     []string{"山泉绕石自寻路，", "题海行舟亦有渡。", "记取关键三两句，", "临场提笔不迷途。"},
		Summary:  "今天记忆提取很顺畅，适合把口诀、公式、核心定义过一遍，形成条件反射。",
		GoodFor:  "默写核心公式与定义、口述解题步骤",
		AvoidFor: "只用眼睛扫书、合上书就忘",
		Aspects:  fortuneAspects{Rhythm: "短时高频回忆，睡前再过一遍提纲", Focus: "高频定理的前提条件与结论形式", Mindset: "记牢关键锚点，其余自然能推出来"},
	},
	{
		LotNo: 8, Level: "上签", Title: "风清月朗",
		Poem:     []string{"拨开浮云见明月，", "疑难之处有新解。", "他山之石可攻玉，", "换个视角自开阔。"},
		Summary:  "遇到卡壳的题不妨换一种切入方式或画图辅助，今天很容易因为灵光一现而想通。",
		GoodFor:  "画图辅助理解、总结一题多解",
		AvoidFor: "在单一死胡同里硬耗半小时以上",
		Aspects:  fortuneAspects{Rhythm: "卡壳超过 8 分钟先标记跳过，回头再看", Focus: "抽象题的几何意义或树/图模型", Mindset: "换条路走不是认输，是找最短路径"},
	},
	{
		LotNo: 9, Level: "上签", Title: "笃行致远",
		Poem:     []string{"案头灯光伴微凉，", "一笔一划写端详。", "不贪速成求扎实，", "来日考场自有光。"},
		Summary:  "踏实书写会带来实实在在的确定感，把过程写规范，检查时能一眼看出对错。",
		GoodFor:  "规范演草纸排版、练习大题采分点",
		AvoidFor: "心算跳步、草稿纸乱涂乱画",
		Aspects:  fortuneAspects{Rhythm: "写慢一点，确保一次算对不返工", Focus: "大题答题格式与关键词表达", Mindset: "把每一道练习当成正式考卷对待"},
	},
	{
		LotNo: 10, Level: "上签", Title: "柳暗花明",
		Poem:     []string{"前村山重疑无路，", "转过弯来见平芜。", "旧错清零心自轻，", "轻装再赴下一程。"},
		Summary:  "今天很适合清理积压的错题本，把曾经做错过的题再做一遍，你会发现自己成长了很多。",
		GoodFor:  "重做错题本旧题、删掉已掌握项",
		AvoidFor: "只顾着做新题，让错题越攒越多",
		Aspects:  fortuneAspects{Rhythm: "先清 10 道旧错题，再开新章节", Focus: "过去反复出错的同类题型", Mindset: "消灭一道旧错，比盲目刷十道新题更有用"},
	},
	{
		LotNo: 11, Level: "上签", Title: "锦囊有策",
		Poem:     []string{"临阵岂能无良谋，", "先分轻重再回头。", "舍得难处留余地，", "全盘稳拿才是优。"},
		Summary:  "策略比蛮力更重要。今天适合练习时间分配和取舍判断，让有限时间产出最高分数。",
		GoodFor:  "做限时套卷并记录每部分耗时",
		AvoidFor: "死磕分值不高却极其耗时的偏题",
		Aspects:  fortuneAspects{Rhythm: "给选填题和大题分别设定硬性截止线", Focus: "考场时间分配与跳题节奏", Mindset: "会做的全拿分，就是超常发挥"},
	},
	{
		LotNo: 12, Level: "中吉", Title: "稳步前行",
		Poem:     []string{"步履不疾亦不迟，", "恰如春雨润新枝。", "今日功课今日毕，", "明朝自会添新知。"},
		Summary:  "没有大起大落，是一切按部就班的好日子。完成既定学习目标就是最大的胜利。",
		GoodFor:  "日常打卡、听课笔记整理、常规作业",
		AvoidFor: "临时给自己加过高期望导致挫败",
		Aspects:  fortuneAspects{Rhythm: "保持固定作息，饭后散步醒脑", Focus: "把当天课堂重点消化完毕", Mindset: "平平淡淡的推进，积少成多最可怕"},
	},
	{
		LotNo: 13, Level: "中吉", Title: "温故知新",
		Poem:     []string{"旧卷翻来墨犹新，", "当时未解今始明。", "莫嫌重复无新意，", "熟到极处自通灵。"},
		Summary:  "今天新内容吸收速度一般，但回顾旧知识会有意外收获，适合把前几章收个尾。",
		GoodFor:  "复习旧笔记、重构思维导图分支",
		AvoidFor: "一口气连啃三节全新高难内容",
		Aspects:  fortuneAspects{Rhythm: "七分复习旧题，三分预习新课", Focus: "过去做过但当时似懂非懂的题", Mindset: "把七成熟变成十分熟，最稳妥"},
	},
	{
		LotNo: 14, Level: "中吉", Title: "晨钟微醒",
		Poem:     []string{"早起推窗风微凉，", "清醒一刻胜千行。", "莫待日暮方动手，", "趁早落笔少慌忙。"},
		Summary:  "越早开始越占主动。如果拖到晚上再动笔，效率容易打折，尽早把最硬的任务先做了。",
		GoodFor:  "趁清醒先处理最费脑子的核心任务",
		AvoidFor: "把重要任务一直拖到临睡前",
		Aspects:  fortuneAspects{Rhythm: "先难后易，头脑最清时做计算和推导", Focus: "最容易一拖再拖的那门课", Mindset: "先开个五分钟的头，阻力就消了一半"},
	},
	{
		LotNo: 15, Level: "中吉", Title: "静水深流",
		Poem:     []string{"喧嚣不入小书房，", "一盏茶烟伴书香。", "少看热闹多自省，", "自有清气满行囊。"},
		Summary:  "远离外界杂音能帮你守住注意力，今天适合独自安静钻研，少在群里刷无效焦虑消息。",
		GoodFor:  "静音沉浸刷题、独立思考难题",
		AvoidFor: "频繁刷经验贴对比进度、被别人节奏带偏",
		Aspects:  fortuneAspects{Rhythm: "开启手机勿扰，专注一段完整时间", Focus: "自我核对答案并写出完整解析", Mindset: "安静扎根的时候，不必急着向谁证明"},
	},
	{
		LotNo: 16, Level: "中吉", Title: "轻舟已过",
		Poem:     []string{"昨夜风急今日休，", "且放行囊上轻舟。", "前事已过不必念，", "抬眼新程在前方。"},
		Summary:  "哪怕前两天状态不佳或进度落后，今天也是重新对齐节奏的好起点，别被昨天的自责绊住。",
		GoodFor:  "重新规划本周剩余待办、轻装重启",
		AvoidFor: "因为昨天没学完而继续摆烂一整天",
		Aspects:  fortuneAspects{Rhythm: "砍掉不切实际的补课清单，只留核心三件", Focus: "今天就能立刻完成的小闭环", Mindset: "任何时候重新开始都不晚"},
	},
	{
		LotNo: 17, Level: "中吉", Title: "采菊东篱",
		Poem:     []string{"小憩片刻再提笔，", "松紧相宜方长久。", "莫把弓弦拉太满，", "留得精神战后头。"},
		Summary:  "今天需要注意劳逸结合，硬撑并不会提高正确率，适当运动或午休反而能让下午状态翻倍。",
		GoodFor:  "短休后高效冲刺、整理书桌与错题夹",
		AvoidFor: "连续四小时不喝水不起身硬熬",
		Aspects:  fortuneAspects{Rhythm: "学 40 分钟必须起身活动 5 分钟", Focus: "质量优先于时长，保证做一题会一题", Mindset: "会休息的人，才能跑完长跑"},
	},
	{
		LotNo: 18, Level: "中签", Title: "稳住别浪",
		Poem:     []string{"波澜微起莫惊慌，", "先读题干莫匆忙。", "一字看漏千般错，", "细审条件保无妨。"},
		Summary:  "今天容易因为自信或求快而看漏题干里的限制条件，做题时放慢半拍反而最快。",
		GoodFor:  "圈画题干关键词、做完立刻核对单位与符号",
		AvoidFor: "扫一眼题目就凭直觉秒选",
		Aspects:  fortuneAspects{Rhythm: "先做 15 道基础题稳住心神", Focus: "「不正确」「至少」「非负整数」等限定词", Mindset: "慢一点看清题意，省下后面十分钟改错"},
	},
	{
		LotNo: 19, Level: "中签", Title: "微云遮月",
		Poem:     []string{"偶有疲倦勿强求，", "先做拿手解心忧。", "莫因一题困半日，", "留到明朝再回头。"},
		Summary:  "思路可能偶有卡顿，遇到绕不过去的题目先做标记，不要让一道题毁掉整晚的学习情绪。",
		GoodFor:  "先保底拿手题、整理简单易记的知识点",
		AvoidFor: "和一道超纲难题死磕到怀疑人生",
		Aspects:  fortuneAspects{Rhythm: "卡壳就切换轻量记忆或听力任务", Focus: "确保常规题型不失手", Mindset: "今天的状态只是小波动，明天又是一条好汉"},
	},
	{
		LotNo: 20, Level: "中签", Title: "谨言慎算",
		Poem:     []string{"一步走错满盘偏，", "草稿纸上莫省钱。", "行行对齐步步查，", "平平稳稳过险关。"},
		Summary:  "计算失误的风险略高，尤其在移项、求导、进制转换或下标边界上要格外留心。",
		GoodFor:  "分步写出中间过程、用特殊值检验结论",
		AvoidFor: "在草稿纸角落挤成一团心算多步",
		Aspects:  fortuneAspects{Rhythm: "每算完一道大题，花 30 秒倒推验算", Focus: "符号变换、数组下标与循环边界", Mindset: "把小心当成一种肌肉记忆"},
	},
	{
		LotNo: 21, Level: "中签", Title: "先抑后扬",
		Poem:     []string{"起手微涩不足奇，", "多磨两题气自齐。", "守得云开见晴日，", "后半程里占先机。"},
		Summary:  "刚开始进入学习状态可能有点费劲，坚持熬过前 20 分钟的启动阻力，后面会顺畅很多。",
		GoodFor:  "先做简单背诵或抄写热身再做刷题",
		AvoidFor: "开头 10 分钟觉得没状态就直接放弃",
		Aspects:  fortuneAspects{Rhythm: "用 10 分钟低门槛任务启动大脑", Focus: "把第一阶段的小任务做完再看表", Mindset: "启动摩擦很正常，动起来就顺了"},
	},
	{
		LotNo: 22, Level: "中签", Title: "查漏补缺",
		Poem:     []string{"木桶盛水看短板，", "补上一块便周全。", "不避弱项敢直面，", "临考方能少遗憾。"},
		Summary:  "今天最怕挑肥拣瘦只做自己擅长的题，真正能帮总分往上提的，是你最不想碰的那一块。",
		GoodFor:  "直面薄弱章节、重做标记星号的难点",
		AvoidFor: "躲在舒适区里反复刷已经全会的题",
		Aspects:  fortuneAspects{Rhythm: "把黄金时段分出一半给最弱一科", Focus: "平时最容易跳过的考点与概念", Mindset: "现在发现漏洞，是为了考场上不踩坑"},
	},
	{
		LotNo: 23, Level: "中签", Title: "守正出奇",
		Poem:     []string{"基础不牢地动摇，", "莫追奇技忘根本。", "把书读薄再读厚，", "正途从来胜偏门。"},
		Summary:  "相比记住稀奇古怪的秒杀技巧，把教材原话和基本定理吃透在今天更有性价比。",
		GoodFor:  "回扣课本例题、手推基础公式",
		AvoidFor: "迷信万能套路、忽略定理适用条件",
		Aspects:  fortuneAspects{Rhythm: "对照大纲自检基础概念是否都能讲明白", Focus: "教材课后基础题与经典例题", Mindset: "真题九成考的都是基本功的组合"},
	},
	{
		LotNo: 24, Level: "平签", Title: "休养生息",
		Poem:     []string{"弦紧易折弓需松，", "偶作停顿非虚空。", "养足精神明朝用，", "不争一夕一时功。"},
		Summary:  "身心能量偏低，强行拉长战线只会徒增疲惫。降低今天的目标量，保质完成核心一点即可。",
		GoodFor:  "轻量复习、整理笔记、早点休息",
		AvoidFor: "熬夜透支、因为状态差自我攻击",
		Aspects:  fortuneAspects{Rhythm: "做完 1 组核心练习就收工，早睡半小时", Focus: "只需守住连续打卡不断档", Mindset: "休息也是备考计划里的正经环节"},
	},
	{
		LotNo: 25, Level: "平签", Title: "去繁就简",
		Poem:     []string{"千头万绪难一次，", "先挑一件动手写。", "做完小事定心神，", "杂念消散自清明。"},
		Summary:  "待办太多时容易大脑过载，今天适合做减法：写下最重要的一件事，做完再谈其他。",
		GoodFor:  "删减冗余任务、只抓一件最关键的事",
		AvoidFor: "同时开五本书、十个网页标签来回切",
		Aspects:  fortuneAspects{Rhythm: "桌面只留当前要用的书和笔", Focus: "单一明确的小目标（例如搞定 1 个知识点）", Mindset: "完成一件小事，胜过空想十件大事"},
	},
	{
		LotNo: 26, Level: "平签", Title: "韬光养晦",
		Poem:     []string{"竹在土中先扎根，", "三年不动一朝伸。", "莫忧此刻未见果，", "每分积累皆留痕。"},
		Summary:  "成绩暂时看不出跃升很正常，能力增长常常滞后于努力。继续安静打磨基本功即可。",
		GoodFor:  "基础词汇、基本运算、常规错题复盘",
		AvoidFor: "才学三天就频繁测验要求立竿见影",
		Aspects:  fortuneAspects{Rhythm: "按固定节奏推进，不过度关注单次正确率", Focus: "每天必做的日常基本功", Mindset: "看不见的根系越深，后面长得越快"},
	},
	{
		LotNo: 27, Level: "平签", Title: "退一步明",
		Poem:     []string{"当局往往易迷局，", "抽身半步看全盘。", "写篇手账理思路，", "明日再战心自宽。"},
		Summary:  "如果觉得最近学得有点乱，停下来花十五分钟复盘一下方法和方向，比低头盲冲更划算。",
		GoodFor:  "写学习手账复盘、调整下周计划",
		AvoidFor: "用机械忙碌掩盖方向上的混乱",
		Aspects:  fortuneAspects{Rhythm: "留 15 分钟做本周得失复盘", Focus: "最近丢分最多到底是什么原因", Mindset: "停下来校准方向，是为了走得更快"},
	},
	{
		LotNo: 28, Level: "平签", Title: "心平气和",
		Poem:     []string{"签文原是心头镜，", "好坏皆由自己成。", "今日无风亦无浪，", "安稳读书便是晴。"},
		Summary:  "平静本身就是很好的状态。不必等所谓的完美灵感，坐在桌前翻开书，就已经超过大多数人。",
		GoodFor:  "日常刷题、复习错题、保持专注习惯",
		AvoidFor: "把希望寄托在运气上、忽略实打实的练习",
		Aspects:  fortuneAspects{Rhythm: "保持平时的作息与步调", Focus: "当前正在学的那一页内容", Mindset: "签是提醒，真正的底气来自于每一道做过的题"},
	},
}

func fortuneRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/fortune/draws", fortuneEndpoint(db, secret, http.StatusOK, fortuneList))
	router.POST("/api/fortune/draws", fortuneEndpoint(db, secret, http.StatusCreated, fortuneCreate))
	router.DELETE("/api/fortune/draws/:id", fortuneEndpoint(db, secret, http.StatusOK, fortuneDelete))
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
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(fortuneCatalog))))
	if err != nil {
		return fortuneLot{}, err
	}
	return fortuneCatalog[n.Int64()], nil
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
