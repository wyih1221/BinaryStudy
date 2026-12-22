SET NAMES utf8mb4;

START TRANSACTION;

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n顺序表插入/删除平均需要移动数据，只有插在表尾等特殊情况才不移动，B 把特殊情况当成一般结论，错误；链表（含静态链表）插删只改指针，不移动数据，A、D 正确；C 的“可能不需要移动”也正确。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-01';

UPDATE practice_question_detail
SET stem = '初始为空的栈 S 按下列规则操作：入栈时如果栈空或待入栈元素 e 大于栈顶元素，则将 e 入栈；否则栈顶元素出栈，然后 e 立刻入栈。当入栈序列为空时，S 中的全部元素依次出栈。除上述两种情况能进行出栈操作外，其他情况不允许出栈，若入栈序列为 2，9，5，4，12，12，18，10，则出栈序列是：',
    options = '[{"key":"A","text":"9，2，5，4，12，18，12，10","analysis":""},{"key":"B","text":"9，5，12，18，10，12，4，2","analysis":""},{"key":"C","text":"9，5，12，18，12，10，4，2","analysis":""},{"key":"D","text":"9，5，18，10，12，12，4，2","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n模拟栈的变化：2 入栈 [2]；9 入栈 [2,9]；5<9，弹出 9 再压 5 → [2,5]（出 9）；4<5，弹出 5 再压 4 → [2,4]（出 5）；12 入栈 [2,4,12]；第二个 12 不大于栈顶，弹出 12 再压 12（出 12）；18 入栈 [2,4,12,18]；10<18，弹出 18 再压 10（出 18）→ [2,4,12,10]。最后全部出栈得 10,12,4,2。出栈序列为 9,5,12,18,10,12,4,2。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-02';

UPDATE practice_question_detail
SET stem = '结点 Y 是二叉树 T 的一个分支节点，在 T 的先序遍历序列中，若结点 X 排在结点 Y 的前面，则关于结点 X 和结点 Y 的叙述中，正确的是（ ）\n\nⅠ. X 可能是 T 的根\nⅡ. X 可能是叶结点\nⅢ. X 可能是 Y 的祖先结点\nⅣ. X 可能是 Y 的右兄弟结点\nⅤ. X 可能在 Y 的左子树或右子树上',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n先序遍历顺序为根→左子树→右子树。X 排在 Y 前：X 可以是根（Ⅰ），可以是 Y 的祖先（Ⅲ），也可以是 Y 左子树中的结点甚至叶结点（Ⅱ）。Y 的右兄弟在 Y 的整个子树之后才访问，Y 的左/右子树中的结点也在 Y 之后访问，故Ⅳ、Ⅴ错误。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-03';

UPDATE practice_question_detail
SET stem = '采用 Dijkstra 算法对图 G 求从顶点 0 到其余各顶点的最短路径。`path[i]` 保存的是当前找到的从顶点 0 到顶点 i 的最短路径上的顶点 i 的前驱顶点，没有前驱顶点时用 -1 表示。当求出第二条最短路径并更新 path 数组后，`path[1]` 至 `path[5]` 中的值依次为：\n\n![第4题图](/api/exam-assets/exam-2027-04/q04.png)',
    options = '[{"key":"A","text":"0，1，-1，-1，5","analysis":""},{"key":"B","text":"0，1，-1，5，0","analysis":""},{"key":"C","text":"0，5，-1，5，0","analysis":""},{"key":"D","text":"5，5，-1，5，0","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n初始 d[1]=10（path[1]=0）、d[5]=8（path[5]=0），其余为∞。除源点外第一条最短路径终点为 5，确定后经 5 松弛：d[2]=8+7=15（path[2]=5）、d[4]=8+6=14（path[4]=5），d[1] 仍为 10。第二条最短路径终点为 1，经 1 松弛：d[2]=10+3=13<15，path[2]=1；1→5 不能缩短。此时 3 尚不可达，path[3]=-1。故 path[1..5]=0,1,-1,5,0。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-04';

UPDATE practice_question_detail
SET stem = '含 n（n≥3）个结点的不同树形的二叉树组成的集合表示为 BT(n)，含 n（n≥3）个结点的不同树形的树组成的集合表示为 T(n)。下列等式正确的是：',
    options = '[{"key":"A","text":"|BT(n)|=|T(n+1)|","analysis":""},{"key":"B","text":"|BT(n+1)|=|T(n)|","analysis":""},{"key":"C","text":"|BT(n+2)|=|T(n+1)|+|T(n)|","analysis":""},{"key":"D","text":"|T(n+2)|=|BT(n+1)|+|BT(n)|","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n|BT(n)| 是含 n 个结点的二叉树形态数，即 Catalan 数 C_n。按“左孩子右兄弟”表示，n+1 个结点的树去掉根的右链后与 n 个结点的二叉树一一对应，所以 |T(n+1)|=|BT(n)|。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-05';

UPDATE practice_question_detail
SET stem = '序列 a₁，a₂，…，aₙ（n≥2）是大根堆。插入元素 aₙ₊₁，并通过元素交换恢复大根堆，调整过程中元素交换次数最多为多少？',
    options = '[{"key":"A","text":"⌊log n⌋","analysis":""},{"key":"B","text":"⌈log n⌉","analysis":""},{"key":"C","text":"⌊log(n+1)⌋","analysis":""},{"key":"D","text":"⌈log(n+1)⌉","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n新元素插在堆的末尾（第 n+1 个位置），沿父链自下而上交换，最多交换到根。完全二叉树中第 n+1 个结点到根共有 ⌊log₂(n+1)⌋ 条边，故交换次数最多为 ⌊log₂(n+1)⌋。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-06';

UPDATE practice_question_detail
SET stem = '在递增有序表 V₁，V₂，…，V₁₀ 中进行折半查找。下列关键字比较序列中不可能出现的是：',
    options = '[{"key":"A","text":"V₅，V₂，V₄，V₃","analysis":""},{"key":"B","text":"V₅，V₈，V₉，V₁₀","analysis":""},{"key":"C","text":"V₆，V₃，V₂，V₁","analysis":""},{"key":"D","text":"V₆，V₉，V₈，V₇","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n按 mid=⌊(low+high)/2⌋：A 中先比较 V5，若向左则区间 V1~V4，mid=V2；再向右则区间 V3~V4，下一次应比较 V3，不可能直接比较 V4，自相矛盾。B（V5→V8→V9→V10）、D（V6→V9→V8→V7）的走向都能对应一条从根到叶的判定路径，C（V6→V3→V2→V1）同理。注：严格按首次取 V5 的约定，C、D 以 V6 开头也不符，疑为回忆版转录误差；按答案以 A 的区间走向自相矛盾为准。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-07';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n删除 35 后 30 变为叶结点，结点 38 的左子树高 1、右子树高 3，BF=-2 失衡；其右孩子 70 的左子树高 2、右子树高 1，BF=+1，需做 RL 旋转：先对 70 右旋使 58 上升，再对 38 左旋，58 成为根。结果为根 58，左子树 38(30,56)，右子树 70(66,80)。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-08';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n红黑树要求红结点的孩子必为黑结点，因此红结点的父结点必为黑（B）；黑结点的父结点可黑可红（A 错），黑结点的孩子可红可黑（C 错）；红结点的父结点是黑色，但父结点的兄弟结点（红结点的叔叔）可红可黑（D 错）。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-09';

UPDATE practice_question_detail
SET stem = '一维数组 A 存有 n 个正整数（n≥2）。要求把所有偶数排在奇数之前，并保持偶数之间、奇数之间原有的相对次序。下列不宜采用哪种排序？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n题目要求偶数在前、奇数在后，且同类元素相对次序不变，属于稳定划分。插入、起泡是稳定排序，基数排序按“奇偶”关键字稳定分配也能实现；快速排序的划分会交换不相邻元素、打乱相对次序，不宜采用。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-10';

UPDATE practice_question_detail
SET stem = '以下排序算法中，最好与最坏情况下时间复杂度相同的是：\n\nⅠ. 堆排序\nⅡ. 插入排序\nⅢ. 快速排序\nⅣ. 归并排序\nⅤ. 简单选择排序',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n堆排序、归并排序最好/最坏均为 O(nlog n) 与 O(nlog n)，简单选择排序均为 O(n²)；插入排序最好 O(n)、最坏 O(n²)，快排最好 O(nlog n)、最坏 O(n²)。最好与最坏相同的是Ⅰ、Ⅳ、Ⅴ。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-11';

UPDATE practice_question_detail
SET stem = '源程序文件转可执行目标过程包含下列Ⅰ～Ⅳ共 4 步，其中与 ISA 相关的是：\n\nⅠ. 预处理\nⅡ. 编译\nⅢ. 汇编\nⅣ. 链接',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\n预处理只做宏展开、文件包含等文本处理，与 ISA 无关（Ⅰ）；编译把源程序翻译成该 ISA 的指令，汇编生成机器码，链接按该 ISA 的目标文件格式与重定位规则合并，都与 ISA 相关（Ⅱ、Ⅲ、Ⅳ）。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-12';

UPDATE practice_question_detail
SET stem = '某计算机 M 主频为 1GHz。整数乘法指令 CPI 为 5，左移指令 CPI 为 2。P 包含 20000 条指令，5% 是乘 8 指令，P 执行时间为 80μs。编译时用左移 3 位代替乘 8，得 P′。则 P′ 执行时间为：',
    options = '[{"key":"A","text":"76 μs","analysis":""},{"key":"B","text":"77 μs","analysis":""},{"key":"C","text":"78 μs","analysis":""},{"key":"D","text":"79 μs","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\nP 的总周期数 = 80μs × 1GHz = 80000。乘 8 指令 20000×5%=1000 条，每条 5 周期，共 5000 周期；换成左移 3 位后每条 2 周期，共 2000 周期，节省 3000 周期。P′ 需 77000 周期 = 77μs。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-13';

UPDATE practice_question_detail
SET stem = '某计算机按字节编址，采用小端方式，short 型长度为 16 位。执行 C 语言代码段 P：\n\n```c\nunsigned short m = 65531;\nshort n = m;\n```\n\nm、n 按从小到大连续。m 的地址 8AB0 0120H。P 执行完成后，n 真值、8AB0 0120H 里的内容：',
    options = '[{"key":"A","text":"-5，FBH","analysis":""},{"key":"B","text":"-5，FFH","analysis":""},{"key":"C","text":"65531，FBH","analysis":""},{"key":"D","text":"65531，FFH","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\nm=65531=0xFFFB，赋给 short 型 n 后按补码解释为 -5。小端方式低位字节存低地址：m 在 8AB00120H 存 FBH、8AB00121H 存 FFH；n 紧接其后在 8AB00122H 存 FB FF。故 n 真值为 -5，地址 8AB00120H 内容为 FBH。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-14';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n有符号数比较大小使用 SF、OF、ZF（如 SF⊕OF 与 ZF 判大小）；CF 是进位/借位标志，用于无符号数比较。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-15';

UPDATE practice_question_detail
SET stem = 'IEEE 754 单精度浮点数 x、y 的机器数分别为 7F400000H、7FC00000H，则 x+y 的结果是什么？',
    options = '[{"key":"A","text":"3.5×2¹²⁷","analysis":""},{"key":"B","text":"4.5×2¹²⁷","analysis":""},{"key":"C","text":"∞","analysis":""},{"key":"D","text":"NaN","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\n7F400000H：符号 0，阶码 FE=254 → 2^127，尾数 1.5 → 1.5×2¹²⁷；7FC00000H：阶码 FF=255 且尾数非 0，是 NaN。x+NaN 结果为 NaN。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-16';

UPDATE practice_question_detail
SET stem = '某机按字节编址，内存条由 8 个 8M×8 位的 DRAM 芯片交叉编址构成，存储器总线宽度为 64 位。读取从地址 2001A0CH 开始的一个 8B 数据，至少需要读内存多少次？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n8 片 8M×8 位 DRAM 按字节交叉编址，总线宽 64 位即每次可并行读 8B，地址低 3 位为片内字节偏移。起始地址 2001A0CH 低 3 位为 100B（偏移 4），读 8B 会跨 8B 边界（…A08~A0F 与 …A10~A17），至少需读 2 次。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-17';

UPDATE practice_question_detail
SET stem = '某机按字节编址，采用 32 位定长指令。分支指令各位段为：31～17 位 imm，16～12 位 rs1，11～7 位 rs2，6～0 位 op。目标地址为 PC+(SEXT(imm)<<2)，其中 PC 为该分支指令的地址，SEXT 表示符号扩展。某段连续的 10 条指令中，最后一条是分支指令，跳转目标为第一条指令，则 imm 字段的内容是什么？',
    options = '[{"key":"A","text":"7FD8H","analysis":""},{"key":"B","text":"7FDCH","analysis":""},{"key":"C","text":"7FF6H","analysis":""},{"key":"D","text":"7FF7H","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\n分支指令是连续 10 条中的第 10 条，其地址 = 首条地址 + 9×4 = 首条 + 36；目标是首条，故偏移量为 -36，以字为单位是 -9。imm 为 15 位补码：-9 = 0x7FFF-8 = 0x7FF7。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-18';

UPDATE practice_question_detail
SET options = '[{"key":"A","text":"BFFF0104H，00002000H","analysis":""},{"key":"B","text":"BFFF010CH，00002000H","analysis":""},{"key":"C","text":"BFFF0104H，00002004H","analysis":""},{"key":"D","text":"BFFF010CH，00002004H","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n调用指令把返回地址（PC+4=00002004H）压栈，栈向低地址增长：SP=BFFF0108H-4=BFFF0104H；执行返回指令弹出返回地址送 PC，PC=00002004H。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-19';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n虚拟页大小决定虚地址中页号与页内偏移的位数划分，涉及地址转换结构、页表组织等 ISA/系统结构层面的约定，改变它要修改指令与地址转换规范；增大 Cache、加宽总线、动态分支预测都属于微架构实现优化。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-20';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n整数除零没有“无穷大”这种整数值，商为无穷大只适用于 IEEE 754 浮点运算。三个平台分别产生异常、得 0、得 -1，都属于实现定义的处理方式；规定“其商为无穷大”不合理。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-21';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n按答案：带转发的五段流水线中，I2 对 r1 的依赖可由 I1 转发到 EX 级，I3 对 r5 的依赖可由 I2 转发，I4 与前面存在转发无法消除的相关，需阻塞。注：回忆版中转登记号可能有误——按题面字面 I4 只读 r7、r8，与 I1~I3 无数据相关，此处以原卷答案 A 为准。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-22';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n分时操作系统出现顺序：MULTICS（1960 年代分时系统）→ UNIX（1969）→ MINIX（1987，教学用系统）→ Linux（1991）。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-23';

UPDATE practice_question_detail
SET stem = '下列哪些操作由时钟中断服务程序完成？\n\nⅠ. 开中断\nⅡ. 更新系统时间\nⅢ. 保存断点\nⅣ. 保存 CPU 当前运行模式',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n进入中断服务程序时，保存断点（PC）与 CPU 当前状态/运行模式由硬件中断隐指令完成，不属于服务程序（Ⅲ、Ⅳ）；服务程序内开中断（允许中断嵌套）并更新系统时间/时钟计数（Ⅰ、Ⅱ）。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-24';

UPDATE practice_question_detail
SET stem = '某微内核操作系统，创建进程由进程管理服务程序完成，从用户进程 P 发出创建进程到 P 创建成功，CPU 运行模式切换次数至少多少次？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n微内核下：P（用户态）→陷入内核发消息（1 次切换）→内核把消息转发给进程管理服务（用户态，第 2 次）→服务完成后返回内核（第 3 次）→内核返回 P（第 4 次），至少 4 次。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-25';

UPDATE practice_question_detail
SET stem = '某操作系统采用写时复制技术创建进程。进程 P 创建子进程 S，以下说法中错误的是哪一项？',
    options = '[{"key":"A","text":"S 与 P 可共享部分页表","analysis":""},{"key":"B","text":"S 可共享 P 已打开的文件","analysis":""},{"key":"C","text":"P 创建 S 时，将 S 的数据段所在页的访问权限设为可读写","analysis":""},{"key":"D","text":"首次修改 P 与 S 的共享页时，内核需分配一个新页框并复制该页","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\n写时复制 fork：父子进程可共享页表页和已打开文件；共享的数据页被设为只读，任一进程写时触发保护异常，内核才分配新页框并复制该页。C 说“设为可读写”会破坏写时复制，错误。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-26';

UPDATE practice_question_detail
SET stem = '某单 CPU 操作系统能成功处理 n 个周期性实时任务。每个任务的周期为 100ms，每个任务在一个执行周期中的 CPU 执行时间为 20ms，任务调度和切换共需耗时 15μs。n 的最大值是多少？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\n每个任务每个周期占用 20ms 执行时间 + 15μs 调度切换 = 20.015ms。n 个任务需满足 n×20.015ms ≤ 100ms，n≤4.996，最大整数为 4（5 个需 100.075ms，超周期）。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-27';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\n同一进程的多个线程共享地址空间和页表，线程切换只需切换寄存器、栈指针等现场，不需要更换页表基址寄存器；进程切换才需更新页表基址寄存器。D 错误。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-28';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n页缓冲在内存中缓存淘汰页和空闲页框，回收的页面成批写回磁盘、缺页时可直接从缓冲取用页框，从而缩短单次缺页处理时间；B、C 只影响缺页次数，D 增大单页清零/复制开销。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-29';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\n删除未打开且无其他硬链接的文件：先按文件名查找目录项获得索引结点号，再回收该文件占用的磁盘块，回收索引结点，最后删除目录项。A 的顺序正确。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-30';

UPDATE practice_question_detail
SET stem = '某 FAT32 文件系统的每个 FAT 表项占 4B，高 4 位为保留字段，簇大小为 512B。存放单个 FAT 表所需的簇数最多为多少？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\nFAT32 表项 4B，高 4 位保留，簇号占 28 位，最多 2²⁸ 个簇，FAT 表需 2²⁸×4B=2³⁰B=1GB。每簇 512B，存放 FAT 表需 2³⁰/2⁹=2²¹=2M 个簇。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-31';

UPDATE practice_question_detail
SET stem = '下列关于神经网络处理器（NPU）的说法中，正确的是哪些？\n\nⅠ. NPU 可提高 CPU 对神经网络的处理性能\nⅡ. AI 应用程序可通过系统调用使用 NPU 算力\nⅢ. 操作系统可通过轮询判断 NPU 是否完成计算\nⅣ. 一个 NPU 驱动程序可同时驱动多个 NPU 外设',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\nNPU 是独立加速处理器，承担神经网络计算、减轻 CPU 负担，而不是提高 CPU 自身的神经网络处理性能，Ⅰ错误；应用可通过驱动/系统调用使用 NPU 算力（Ⅱ正确）；操作系统可用轮询方式判断 NPU 是否完成（Ⅲ正确）；一个驱动程序可同时驱动多个同类 NPU 外设（Ⅳ正确）。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-32';

UPDATE practice_question_detail
SET explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\nTCP/IP 体系结构应用层的下一层是传输层，TCP 提供端到端的可靠传输；数据表示与转换、会话管理与同步分别属 OSI 表示层/会话层，路由选择与转发属网络层。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-33';

UPDATE practice_question_detail
SET stem = '地面主机甲、乙通过一台空间路由器互联。卫星轨道高度为 480 km，信号传播速度为 300 000 km/s，卫星链路的上、下行带宽均为 20 Mbps。若甲通过存储转发的分组交换方式向乙发送一个大小为 1 MB 文件（1 M=10⁶），分组长 1000 B。忽略分组首部开销，则从甲发送文件数据开始，到乙接收到整个文件为止所需时间至少是？',
    options = '[{"key":"A","text":"600 ms","analysis":""},{"key":"B","text":"402 ms","analysis":""},{"key":"C","text":"403.2 ms","analysis":""},{"key":"D","text":"403.6 ms","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\n单程传播时延 480km/300000km/s=1.6ms，分组发送时延 1000B×8/20Mbps=0.4ms。卫星存储转发：首包到达时间 = 甲发送 0.4 + 上行 1.6 + 卫星收完再发送 0.4 + 下行 1.6 = 4.0ms；后续分组流水线式每 0.4ms 到达一个，共 1000 个分组，总时间 = 4.0 + 999×0.4 = 403.6ms（即 400ms 发送 + 3.6ms）。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-34';

UPDATE practice_question_detail
SET options = '[{"key":"A","text":"00-01-23-45-67-8B","analysis":""},{"key":"B","text":"00-01-23-45-67-8C","analysis":""},{"key":"C","text":"00-01-23-45-67-8D","analysis":""},{"key":"D","text":"00-01-23-45-67-8E","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\nH1(192.168.10.1) 与 H2(192.168.20.1) 不在同一网段，H1 的 ARP 解析目标是默认网关 R1 的 E1 接口（MAC 尾号 8C）。R1 的 ARP 响应经 AP 封装成 802.11 帧发给 H1：地址 1=接收方 H1（8A），地址 2=发送方 AP（8B），地址 3=源地址，即真正发出 ARP 响应的 R1（8C）。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-35';

UPDATE practice_question_detail
SET stem = '主机甲使用 SR 向乙发送数据，帧序号采用 3 比特，发送窗口与接收窗口大小相等，且为最大合理值，乙自 t₀ 时刻起到 t₁（t₁>t₀）时刻为止，依次接收到 0、1、2、3、5、6 号帧，并依次发送了 ACKx 对 x 号帧进行确认，若乙在 t₂（t₂>t₁）时刻再次收到 2 号帧，则乙采取的正确操作是？',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**A**。\n\nSR 协议中序号 3 位，接收窗口最大为 2^(3-1)=4。乙已按序收到 0~3 并接收了 5、6，2 号帧是之前已收到的重复帧：丢弃该帧，并重发 ACK2 再次确认 2 号帧及之前的数据。选 A。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-36';

UPDATE practice_question_detail
SET stem = '图中 S1 的初始交换表为 00-11-22-33-44-AA→端口1、00-11-22-33-44-BB→端口2，S2 的表为空。H3、H5 的 MAC 地址分别为 00-11-22-33-44-AA、00-11-22-33-44-BB。所有网卡均处于混杂模式，以便接收到所有到达的帧。若 t₁（t₁>t₀）时刻 H1 先向 H3 发送单播 MAC 帧 F1，t₂（t₂>t₁）时刻 H5 向 H1 发送一个单播 MAC 帧 F2，t₀ 到 t₂ 期间没有其他通信。分别能收到 F1、F2 的主机集合是：\n\n![第37题图](/api/exam-assets/exam-2027-37/q37.png)',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**B**。\n\nF1(H1→H3)：S2 学习 H1 后泛洪到 H2、H3 和 S1；S1 表中 AA→端口1，只从端口1 转发，故只有 H2、H3 收到（Hub 侧收不到）。F2(H5→H1)：帧经 Hub 到 S1 端口2，S1 学到 BB→端口2，查表知 H1 在端口1（由 F1 学到），只从端口1 转发；S2 按表只发给 H1；同时 Hub 泛洪给 H4。故 F2 由 H1、H4 收到。选 B。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-37';

UPDATE practice_question_detail
SET stem = '甲、乙建立 TCP 连接并传送数据，时序如图。图中的 x、y 分别是多少？\n\n![第38题图](/api/exam-assets/exam-2027-38/q38.png)',
    options = '[{"key":"A","text":"1000，1000","analysis":""},{"key":"B","text":"1000，1001","analysis":""},{"key":"C","text":"1001，1001","analysis":""},{"key":"D","text":"1001，1002","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**C**。\n\nSYN 报文占一个序号：甲初始序号 1000，第三个握手 ACK 的序号为 1000+1=1001，故 x=1001；之后甲发 200B 数据占序号 1001~1200；乙发 100B 数据从 2001 开始；甲再发 100B 数据时，因之前只发过 SYN 和纯 ACK（纯 ACK 不占序号），序号仍为 1001，故 y=1001。选 C。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-38';

UPDATE practice_question_detail
SET options = '[{"key":"A","text":"4000，2001，1","analysis":""},{"key":"B","text":"5000，2002，1","analysis":""},{"key":"C","text":"6000，2001，1","analysis":""},{"key":"D","text":"7000，2002，1","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\nM 是乙对报文段 S 的确认：S 中 FIN=1 占一个序号，故确认号 ack_seq=2001+1=2002，ACK=1；S 的 ack_seq=5001 表示甲期望乙下一个发送序号为 5001，乙当前待发序号即 5001，M 的 seq 只要不小于 5001 都可能（例如乙在收到 S 前又发了数据到 7000）。B 的 seq=5000 小于 5001 不可能，A、C 的 ack_seq=2001 没有确认 FIN。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-39';

UPDATE practice_question_detail
SET stem = 'DNS 在域名解析过程中，大多数情况使用 UDP，但也可以使用 TCP。假设某主机在请求解析互联网上一台服务器的 IP 地址过程中，忽略报文传输时延与服务器处理时延。在全部使用 UDP 协议的情况下，整个解析过程耗时为 T。若全部改用 TCP，则整个解析过程至少是多少？',
    options = '[{"key":"A","text":"0.5T","analysis":""},{"key":"B","text":"T","analysis":""},{"key":"C","text":"1.5T","analysis":""},{"key":"D","text":"2T","analysis":""}]',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n参考答案：**D**。\n\nUDP 解析：一次请求-响应，耗时约 1 个 RTT，记为 T。TCP 解析：先三次握手建立连接（客户端视角 1 个 RTT），再发请求并等响应（1 个 RTT），共约 2 个 RTT，至少 2T。选 D。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-40';

UPDATE practice_question_detail
SET stem = '给定整数集合 S={0,1,…,m−1}，其中 0<m≤10。序列 A 的长度为 n，下标从 0 到 n−1，每个元素均属于 S。求包含 S 中全部元素的最短连续子序列 W 的长度。若不存在这样的 W，返回 0。\n\n当 m=4，n=10 时：\n\nA=[0,1,0,3,3,1,0,0,2,0]，最短连续子序列示例为 [3,1,0,0,2]，返回 5。\nA=[0,1,0,3,3,1,0,0,1,0]，不存在，返回 0。\n\n请设计时间效率尽可能高的算法，实现下列函数：`int myfunc(int A[],int n,int m);`\n\n（1）说明算法的基本设计思想。（4 分）\n（2）用 C 或 C++ 给出算法实现。（9 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）用滑动窗口维护覆盖范围。用 l、r 记录窗口的左右端点，cnt[x] 统计 x 在窗口内出现的次数，k 记录计数大于 0 的元素种数。右端加入一个元素，只有它的计数从 0 变成 1 时才增加 k。只要 k=m，就用当前长度更新 zuiyou 值，再从左端删除一个元素。若某个计数减至 0，窗口不再覆盖 S，便暂停收缩。对于每个可行窗口，按下式更新最短长度（首次直接记录当前长度）：若 best=0 或 r−l+1<best，则令 best=r−l+1。\n\n（2）代码实现如下：\n\n```c\nint myfunc(int A[], int n, int m) {\n    int cnt[10] = {0}, k = 0, l = 0, best = 0;\n    for (int r = 0; r < n; ++r) {\n        if (++cnt[A[r]] == 1) ++k;\n        while (k == m) {\n            int len = r - l + 1;\n            if (best == 0 || len < best) best = len;\n            if (--cnt[A[l]] == 0) --k;\n            ++l;\n        }\n    }\n    return best;\n}\n```'
WHERE exam_year = 2027 AND question_id = 'exam-2027-41';

UPDATE practice_question_detail
SET stem = '无向带权图 G=(V,E) 如图。图 G 的邻接矩阵 M 中的元素 mᵢⱼ（1≤i,j≤7）保存顶点 i−1 与 j−1 之间的边的权值，无边时为 ∞。M 的上三角部分（不包括主对角线）按行优先方式存入下标从 0 开始的一维数组 B。采用 Prim 算法从顶点 0 开始构造最小生成树 T。\n\n![第42题图](/api/exam-assets/exam-2027-42/q42.png)\n\n（1）B 的元素个数是多少？B[10] 保存哪条边的权值？边 (6,2) 的权值在 B 中的下标是多少？（3 分）\n（2）按 Prim 算法加入 T 的第 1、第 3 和第 5 条边分别是什么？（3 分）\n（3）能否找到 G 的一棵深度优先生成树，其边与 T 完全相同？（1 分）\n（4）为使 G 的某棵广度优先生成树 T₁ 与 T 的重合边最多，应从哪个顶点开始遍历？重合边最多有多少条？给出能得到 T₁ 的任意一个遍历序列。（3 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）共 21 项；B[10] 存边 (1,6) 的权 4；边 (6,2) 对应 B[14]。\n（2）第 1、3、5 条边依次为 (0,1)、(6,3)、(5,4)。\n（3）可以。以顶点 3 为根，可以得到与 T 边集完全相同的 DFS 生成树。\n（4）从顶点 0 或 1 出发。遍历顺序示例 0-1-5-6-2-4-3。除边 (0,6) 外，其余 5 条边均与 T 重合。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-42';

UPDATE practice_question_detail
SET stem = '某计算机按字节编址，主存地址为 24 位，采用页式虚拟存储，虚拟地址为 32 位，页大小为 4KB。数据 TLB 有 4 个表项，采用全相联映射。数据 Cache 的数据区为 1KB，主存块大小为 32B，采用 4 路组相联映射和 LRU 替换算法。char 型占 8 位。程序 P1、P2 中数组 a 的起始虚拟地址均为 20024000H，变量 i、sum 存放在寄存器中。设系统中只有一个程序在执行。两个程序均声明\n\n```c\nint i,sum;char a[1100];\n```\n\nP1\n\n```c\nfor(i=0;i<1100;i++)sum+=a[i];\nfor(i=0;i<1100;i++)a[i]=a[i]&0x0F;\n```\n\nP2\n\n```c\nfor(i=0;i<1100;i++){\n    sum+=a[i];\n    a[i]=a[i]&0x0F;\n```\n\n开始执行 P1 第一个循环时的部分页表（页框号略）\n\n![第43题图](/api/exam-assets/exam-2027-43/q43.png)\n\n（1）访问数据 Cache 时，主存地址 A₂₃～A₀ 如何划分？数组 a 占用多少个主存块？（4 分）\n（2）数据 TLB 表项的标记字段有多少位？页表项中的页框号有多少位？（2 分）\n（3）对于 P1 中第一个 for 循环，访问哪个数组元素会发生 TLB 缺失？说明理由。数据 Cache 的 mingzhonglv 是多少（保留一位小数）？（3 分）\n（4）P1 第二个 for 循环第一次访问 a[0] 发生 Cache 缺失。其所在主存块在第一个循环中访问哪个元素时被替换出去？P1 的第二个 for 循环执行过程中，共发生多少次数据 Cache 缺失？（3 分）\n（5）与 P1 相比，P2 的执行时间更短，给出两种原因。（2 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）PA 划分：Tag（16 位，A23～A8）| 组号（3 位，A7～A5）| 块内偏移（5 位，A4～A0）；数组占 35 个主存块。\n（2）TLB 标记 20 位；页框号 12 位。\n（3）访问 a[0] 发生 TLB 缺失；TLB 初始为空，页 20024H 有效位为 0，需要缺页处理。Cache mingzhonglv≈96.8%（1065/1100）。\n（4）a[0] 所在块在第一个 for 访问 a[1024] 时被替换出去（块 32 替换块 0）。第二个 for 循环 Cache 缺失 15 次。\n（5）P2 更快。原因一：P2 将求和与与操作合并为一次遍历，每个数组元素读入 Cache 后立即被写操作复用（时间局部性好），总 Cache 缺失 35 次；而 P1 分两遍遍历，第二遍开始时部分块已被替换，总缺失 50 次，故 P2 访存开销更小。原因二：合并循环减少了循环条件判断和跳转次数，故 P2 访存开销更小。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-43';

UPDATE practice_question_detail
SET stem = '某计算机主频为 1GHz，CPI 为 4。输入设备 A 的数据传输速率为 2MB/s，对应 I/O 接口的数据端口 DP 为 32 位。\n\n（1）从 A 启动到 DP 装满数据需要多长时间？一条指令的平均执行时间是多少？（2 分）\n（2）若 A 采用独占查询（忙等）I/O 方式，查询程序如下：\n\n```c\nfor (i=0; i<n; i++) {\n    *A_control_port = START;\n    while (*A_status_port != READY);\n    kernelbuf[i] = *A_data_port;\n    ...\n```\n\n每次循环输入 32 位数据。for 语句的循环体包含 12 条指令，用于忙等的 while 语句包含 4 条指令。在一个数据输入过程中需读状态端口多少次？给出计算过程。CPU 为 A 的 I/O 所用时间占 CPU 总时间的百分比是多少？（3 分）\n\n（3）若 A 为块传送设备，采用中断 I/O 方式，中断响应需要 5 个时钟周期，中断处理需要执行 25 条指令。CPU 为 A 的 I/O 所用时间占 CPU 总时间的百分比是多少？给出计算过程。为什么中断处理程序的指令数比独占查询 I/O 方式下查询程序中 for 语句循环体包含的指令数更多？（4 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）一次可以传送 4 个字节数据，每秒传送 2MB，共要传送 0.5M 次，每次时间为 1/0.5M=2μs。主频 1GHz，一个时钟周期 1ns，CPI 为 4 则一条指令需要 4ns。\n（2）采用独占查询则要一直询问，由第一问知每隔 2000ns 可以传送一次数据但在这期间要不断询问，每次询问 4 条指令共 16ns，一共会读状态端口 2000/16=125 次。忙等查询时，CPU 占用率为 100%。\n（3）中断响应 5 个周期，处理需要 25×4 共 100 个周期，每秒传送 0.5M 次，每次中断 5+100=105 个时钟周期。CPU 占用率为 105/2000×100%=5.25%。由于中断处理程序还需要完成保存现场，中断返回等其他任务导致指令条数会比独占查询方式多。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-44';

UPDATE practice_question_detail
SET stem = '某虚拟存储系统的虚拟地址和物理地址均为 32 位，按字节编址，页表项大小为 4B，页大小为 4KB。采用两级页表，虚拟地址的格式为一级页号 10 位、二级页号 10 位、页内偏移量 12 位。\n\n进程 P 创建后，一级页表的起始虚拟地址和起始物理地址均为 F83E0000H。二级页表位于起始虚拟地址和起始物理地址均为 F8000000H 的连续区域中。一级页表的第一个页表项中的页框号为 F8000H，所有页表项中的页框号依次连续递增，存在位均为 1。\n\n进程 P 中的 C 语言数组 a[8][256] 的每个元素占 4B，起始虚拟地址为 12345000H。\n\n（1）P 的所有二级页表占用多少内存？P 的所有页表占用多少内存？（2 分）\n（2）若 a[0][0] 的物理地址为 54321000H，则读 a[2][2] 时，需要访问的一级页表项的虚拟地址及该项中的页框号分别是什么？对应二级页表项的物理地址及该项中的页框号分别是什么？用十六进制表示。（4 分）\n（3）若 a 中所有元素均不在内存中，则顺序读 a 的所有元素至少会产生多少次缺页异常？说明理由。（2 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）二级页表共 1024×4KiB=4MiB。一级页表所在页框 F83E0H 已包含在二级页表区域内，因自映射而无需另计，全部页表实际共占 4MiB。\n（2）a[2][2] 的虚拟地址为 12345808H。一级页号为 048H，二级页号为 345H，页内偏移为 808H。一级页表项虚拟地址为 F83E0120H，页框号为 F8048H。二级页表项物理地址为 F8048D14H，页框号为 54321H。\n（3）至少 2 次。数组按页对齐，大小为 8192B，首次读 a[0][0] 和 a[4][0] 时各缺页一次。'
WHERE exam_year = 2027 AND question_id = 'exam-2027-45';

UPDATE practice_question_detail
SET stem = '进程 P 用于一场乒乓球比赛的售票，全局变量 Count 记录当前待售票数。P 的主线程 Ta 将 Count 初值置为 1000，创建并启动两个售票线程 Tb 和 Tc。比赛开始后，Ta 输出已售票数。\n\n三个线程的部分伪代码如下。售票操作和 printf() 函数都是线程安全的。Tc 的处理与 Tb 类似，负责 C 窗口。请用信号量的 wait()、signal() 操作补充伪代码。给出各信号量的含义和初值，并使临界区尽可能小。\n\n```c\nint Count;\nTa:\nCount = 1000;\n创建并启动Tb 和Tc;\nprintf("已售票数：%d\\n", 1000-Count);\nTb:\nwhile (比赛未开始) {\n...\nif (B 窗口无购票请求) continue;\nif (Count > 0) {\nCount--;\nB 窗口售票操作;\n} else { printf("票已售完"); }\n...\n}\nTc:\nwhile (比赛未开始) {\n...\nif (C 窗口无购票请求) continue;\nif (Count > 0) {\nCount--;\nC 窗口售票操作;\n} else { printf("票已售完"); }\n...\n}\n```',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n互斥信号量 mutex 初值为 1，保护余票检查和扣减。同步信号量 done 初值为 0，记录结束售票的线程数。Tb、Tc 共用下列逻辑，X 分别取 B、C。\n\n```c\nsemaphore mutex = 1, done = 0;\nTa:\nCount = 1000;\n创建并启动Tb 和Tc;\nwait(done);\nwait(done);\nprintf("已售票数：%d\\n", 1000-Count);\nTb / Tc:\nwhile (比赛未开始) {\nif (X 窗口无购票请求) continue;\nwait(mutex);\nif (Count > 0) {\nCount--;\nsignal(mutex);\nX 窗口售票操作;\n} else {\nsignal(mutex);\nprintf("票已售完");\n}\n}\nsignal(done);\n```'
WHERE exam_year = 2027 AND question_id = 'exam-2027-46';

UPDATE practice_question_detail
SET stem = '下图中 R2 运行 NAT，主机 H1、H2 已通过 DHCP 动态取得 IP 地址。图中以点开头的地址省略了共同前缀 192.168.3。\n\n![第47题图1](/api/exam-assets/exam-2027-47/q47-1.png)\n\nR3 路由表的部分信息如下。直连项的下一跳记为"—"。\n\n![第47题图2](/api/exam-assets/exam-2027-47/q47-2.png)\n\n（1）写出 R2 的路由表，包含到子网 1～3、H1 所在子网、DNS 服务器及 Internet 的路由，要求路由表项尽可能少。（5 分）\n（2）在图示网络状态下，H3 接入交换机 S 并通过 DHCP 申请 IP 地址。可供分配的 IP 地址有多少个？范围是什么？（3 分）\n（3）H1 发往 Internet 的 IP 数据报经 R2 转发后，源 IP 地址是什么？（1 分）',
    explanation = '来源：[新东方回忆版](https://kaoyan.xdf.cn/202612/15586560.html)。题面与参考答案以回忆版为准。\n\n（1）利用最长前缀匹配，R2 只需 5 项路由\n\n![第47题解析配图](/api/exam-assets/exam-2027-47/q47-2.png)\n\n> 注：此处的配图与题干中的 R3 路由表相同，疑似上传有误。实际 R2 路由表答案未在页面给出。\n\n（2）共 58 个，范围为 192.168.3.68～192.168.3.125\n（3）源 IP 地址转换为 213.1.1.5'
WHERE exam_year = 2027 AND question_id = 'exam-2027-47';

COMMIT;
