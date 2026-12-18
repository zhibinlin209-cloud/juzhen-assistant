/* 投流 Agent（林总 12-18 定稿的任务书）：每家店每一轮推广一份档案，八个环节 立项 → 调研 → 选词 → 内容和达人 → 预算和计划 → 盯盘 → 调整和复查 → 复盘。
 * 页面 bot/cockpit/tl.html（/cockpit/tl），接口 /cockpit/api/tl/*（web.js，只老板）。规则全在 tlrules.js（纯函数）。
 * 存 data/tl/c-<编号>.json（一份档案一个文件）、data/tl/state.json（晨报、取数、试接口的记录）。
 * 红线：系统只报事实、算差异、提醒、追踪；不调任何会改投放、花钱、发券的接口。提醒只私聊林总。演练档案永远不发消息。
 * 金额按分存（页面上填元），百分数和百分点分开，空着就是还没填（不当 0）。 */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./tlrules');
const CO = require('./tlcourse'); /* 主线：照课程的顺序走（0→1、1→10、复盘），见 tlcourse.js */

const bjNow = t => new Date((t || Date.now()) + 8 * 3600e3);
const ymd = t => bjNow(t).toISOString().slice(0, 10);
const minOf = t => { const d = bjNow(t); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const absMin = (d, t) => { const m = R.hm(t); return d && m !== null ? Math.round(Date.parse(d + 'T00:00:00Z') / 6e4) + m : null; };
const CLOSED = /陈家祠|百信|33小镇|创意产业园|创产/;
const STORES = ['深圳华强北燕南店', '深圳前海HOP店', '深圳白石洲店', '深圳蛇口招商花园城店', '广州江南西店', '珠海玖洲道店', '惠州水东街店', '佛山保利西街店'];

/* ---------- 每个环节要哪些字段：照 GPT 交接包的《也是大排档_投流执行台账.xlsx》，林总任务书第四节点名要的几项另加（标 + 的） ----------
 * 类型：t 文字、L 长文字、y 元（存分）、n 数、p 百分数、d 日期、h 时刻、s 下拉；c 是算出来的（不填） */
const S = (k, l, t, o) => Object.assign({ k, l, t: t || 't' }, o || {});
const PLAT = ['小红书', '抖音', '美团点评'];
const SCHEMA = [
  { n: 1, key: 'lixiang', name: '立项', parts: [
    { key: 'store', title: '门店和本轮目标', form: true, sheet: '门店与画像', cols: [S('门店', '门店', 's', { opts: STORES, req: 1 }), S('城市与商圈', '城市与商圈', 't', { req: 1 }), S('主目标', '主目标 +', 'L', { req: 1 }), S('客群', '客群'), S('主要场景', '主要场景'), S('推广负责人', '推广负责人'), S('首发日期', '首发日期', 'd', { req: 1 }), S('期望变化', '期望变化', 'L'), S('预算范围', '预算范围（元）+', 't', { req: 1 }),
      S('午峰开始', '午峰开始', 'h', { ph: '10:00' }), S('午峰结束', '午峰结束', 'h', { ph: '13:00' }), S('晚峰开始', '晚峰开始', 'h', { ph: '16:00' }), S('晚峰结束', '晚峰结束', 'h', { ph: '20:00' }), S('周末晚峰结束', '周末晚峰结束 +', 'h', { ph: '21:00' }), S('夜宵开始', '夜宵开始 +', 'h'), S('夜宵结束', '夜宵结束 +', 'h'), S('收市复核时间', '收市复核时间 +', 'h', { ph: '22:00' }),
      S('可接桌数', '可接桌数', 'n', { req: 1 }), S('日均实收', '日均实收（元）', 'y'), S('经营基准周期', '经营基准周期'), S('客单', '客单（元）', 'y'), S('实际投放消耗', '实际投放消耗（元）', 'y'), S('广告成交额', '广告成交额（元）', 'y'), S('实际成交ROI', '实际成交 ROI', 'n'), S('同批核销率', '同批核销率', 'p'), S('抖音门店编号', '抖音门店编号'), S('小红书账户编号', '小红书账户编号')] },
    { key: 'auth', title: '各平台账号能看什么（只记授权状态，不存密码、验证码）', sheet: '门店与画像', fixed: ['抖音本地推', '抖音来客', '小红书聚光', '小红书灵犀', '美团与点评'], cols: [S('平台', '平台'), S('门店或账户标识', '门店或账户标识'), S('可用报表及时间', '可用报表及时间'), S('素材授权状态', '素材授权状态'), S('可编辑范围', '可编辑范围'), S('审批与提醒接收人', '审批与提醒接收人'), S('待补项目与负责人', '待补项目与负责人')] },
    { key: 'todo', title: '行动清单', sheet: '行动清单', fixed: ['筹备第1天·明确经营目标', '筹备第1天·核对客群', '筹备第1天·核查竞对', '筹备第1天·自查评价与货架', '筹备第1天·核对经营结果', '筹备第1天·确定改善方向', '筹备第2至3天·定主推品与人选', '筹备第2至3天·选词与分组', '筹备第2至3天·分预算与排期', '筹备第2至3天·提交建计划申请', '推广第0天·登记首发', '推广第0天·记录市场基准', '推广第0天·检查首次消耗', '每日·生成晨报', '每日·查搜索表现', '每日·盯大盘与高峰', '发生预警时·复核与决策', '每日收市前·检查夜间风险', '筹备第4至7天·保留或复测', '推广第7天·首轮复盘', '推广第14天·补录同批订单', '推广第15天·确定下一轮安排'], cols: [S('任务', '时点·任务'), S('负责人', '负责人'), S('截止日期', '截止日期', 'd'), S('状态', '状态', 's', { opts: ['未开始', '进行中', '受阻', '已完成'] }), S('交接说明或证据', '交接说明或证据', 'L')] }] },
  { n: 2, key: 'diaoyan', name: '调研', parts: [
    { key: 'crowd', title: '六路客群（加线下观察）', sheet: '门店与画像', fixed: ['抖音指数', '来客生意经', '美团经营宝', '小红书灵犀', '生意经热点洞察', '生意经搜索分析', '线下观察', '汇总结论'], cols: [S('调研来源', '调研来源'), S('观察对象', '观察对象'), S('统计周期', '统计周期'), S('年龄与性别', '年龄与性别'), S('地域与占比', '地域与占比'), S('需求或机会客群', '需求或机会客群', 'L'), S('证据或缺口', '证据或缺口（没权限写「缺权限」）', 'L')] },
    { key: 'comp', title: '七路竞对（没成交证据的只算线索）', sheet: '竞对与套餐', cols: [S('竞对门店', '竞对门店'), S('证据日期', '证据日期', 'd'), S('来源与链接', '来源与链接'), S('主推菜及套餐', '主推菜及套餐'), S('人均', '人均（元）', 'y'), S('套餐价格', '套餐价格（元）', 'y'), S('顾客喜欢什么', '顾客喜欢什么', 'L'), S('购买顾虑', '购买顾虑', 'L'), S('可借鉴的做法', '可借鉴的做法', 'L'), S('近期改价或上新', '近期改价或上新')] },
    { key: 'pkgs', title: '自家评价和套餐', sheet: '竞对与套餐', cols: [S('套餐名称', '套餐名称'), S('人数与组品', '人数与组品'), S('实付', '实付（元）', 'y'), S('顾客感知价值', '顾客感知价值'), S('高频好评', '高频好评', 'L'), S('高频差评', '高频差评', 'L'), S('曝光访问率', '曝光访问率', 'p'), S('访问成交率', '访问成交率', 'p'), S('处理意见', '处理意见'), S('改进内容与责任人', '改进内容与责任人', 'L')] },
    { key: 'a3', title: 'A3 诊断（七项核对）', sheet: 'A3诊断', fixed: ['新客画像', '潜在客群', '计划受众', '增长来源', '计划行为', '经营结果', '人群资产'], cols: [S('检查项', '检查项'), S('来源', '来源'), S('核对内容', '核对内容'), S('本期数据及周期', '本期数据及周期', 'L'), S('判断', '判断', 's', { opts: ['匹配', '偏差', '待验证'] }), S('建议动作', '建议动作', 'L'), S('复查日期', '复查日期', 'd')] },
    { key: 'be', title: '保本线试算（SOP 04.3；缺值或分母不对只写原因、不给结论）', form: true, sheet: '核销与复盘', cols: [S('券均价', '券均价（元）', 'y'), S('单券毛利', '抽佣前单券毛利（元）', 'y'), S('佣金率', '实际佣金率', 'p'), S('核销率', '同批核销率', 'p'), S('门店系数', '门店假设系数（门店确认）', 'n'), S('广告消耗', '同范围广告消耗（元）', 'y'), S('达人固定费', '同范围达人固定费（元）', 'y'), S('归因支付金额', '同口径归因支付金额（元）', 'y')] }] },
  { n: 3, key: 'xuanci', name: '选词', parts: [
    { key: 'words', title: '候选词库（填了计划编号就是入选词）', sheet: '关键词库', cols: [S('计划词编号', '计划词编号', 't', { req: 1 }), S('计划编号', '计划编号（入选才填）'), S('关键词', '关键词', 't', { req: 1 }), S('来源', '来源 +'), S('地区', '地区 +'), S('类型', '类型', 's', { opts: ['品牌词', '商圈词', '品类词', '竞对词', '场景词', '其他'] }), S('查询日期', '查询日期', 'd'), S('月搜索量', '月搜索量（灵犀等）', 'n'), S('搜索指数', '搜索指数（聚光等，不和月搜索量换算）', 'n'), S('词包量级', '词包量级'), S('调研大盘价', '调研大盘价（元）', 'y'), S('开盘大盘价', '开盘大盘价（元，建计划那一刻，之后不改）', 'y'), S('开盘时间', '开盘时间（日期 时刻）'), S('本方出价', '建计划时本方出价（元）+', 'y'), S('目标位置', '目标位次', 's', { opts: ['首位', '前三', '不限'] }), S('相关性', '笔记和词相关吗 +', 's', { opts: ['相关', '不相关', '不知道'] }), S('素材编号与相关性', '素材编号与相关性'), S('竞对或上下游词', '竞对或上下游词')] }] },
  { n: 4, key: 'neirong', name: '内容和达人', parts: [
    { key: 'mats', title: '素材和达人', sheet: '达人素材', cols: [S('素材编号', '素材编号', 't', { req: 1 }), S('平台', '平台', 's', { opts: PLAT }), S('内容来源', '内容来源', 's', { opts: ['官号', '达人', '素人'] }), S('达人或账号', '达人或账号'), S('受众与授权', '受众与授权'), S('授权到期日', '授权到期日 +', 'd'), S('发布时间', '发布时间', 'd'), S('链接与主推品', '链接与主推品'), S('对应关键词', '对应关键词 +'), S('对应套餐', '对应套餐 +'), S('投放计划及用途', '投放计划及用途'), S('统计周期', '统计周期'), S('消耗', '消耗（元）', 'y'), S('互动成本', '互动成本（元）', 'y'), S('点击率', '点击率', 'p'), S('阅读次数', '阅读次数', 'n'), S('阅读后搜索次数', '阅读后搜索次数（能归到这篇的）', 'n'), S('搜阅比', '搜阅比', 'c'), S('播放次数', '播放次数', 'n'), S('种草搜次数', '种草搜次数', 'n'), S('种草搜占比', '种草搜占比', 'c'), S('成交额', '成交额（元）', 'y'), S('处理意见', '去留', 's', { opts: ['保留', '复测', '换', '停'] }), S('下一步与负责人', '下一步与负责人'), S('达人报价', '达人报价（元）', 'y'), S('受众与历史表现', '受众与历史表现', 'L'), S('互动率', '互动率', 'p'), S('完播率', '完播率', 'p')] }] },
  { n: 5, key: 'jihua', name: '预算和计划', parts: [
    { key: 'caps', title: '平台单日预算（获批上限）', sheet: '计划预算', fixed: ['抖音', '小红书'], cols: [S('平台', '平台'), S('获批上限', '获批上限（元）', 'y'), S('分配合计', '分配合计（元）', 'c'), S('可用余额', '可用余额（元）', 'c'), S('分配核对', '分配核对', 'c'), S('预算日期', '预算日期', 'd')] },
    { key: 'plans', title: '计划（一个计划一行）', sheet: '计划预算', cols: [S('计划编号', '计划编号', 't', { req: 1 }), S('平台', '平台', 's', { opts: PLAT, req: 1 }), S('计划类型', '计划类型'), S('状态', '状态', 's', { opts: R.PLAN_ST, req: 1 }), S('有历史', '有投放历史吗 +', 's', { opts: ['有', '没有'] }), S('后台计划ID', '后台计划 ID +'), S('日预算', '日预算（元）', 'y', { req: 1 }), S('门店及人群', '门店及人群'), S('投放时段', '投放时段'), S('出价模式', '出价模式'), S('出价', '出价（元）', 'y'), S('目标ROI', '目标 ROI', 'n'), S('昨日实际ROI', '昨日实际 ROI', 'n'), S('调前最高ROI', '调前最高 ROI', 'n'), S('观察时间段', '观察时间段'), S('素材或词包', '素材或词包'), S('智能创意', '智能创意'), S('预算来源与审批号', '预算来源与审批号')] }] },
  { n: 6, key: 'dingpan', name: '盯盘', parts: [
    { key: 'snaps', title: '消耗巡检（每次读数一行；插件读到的自动加进来）', sheet: '消耗巡检', cols: [S('计划编号', '计划编号', 't', { req: 1 }), S('日期', '日期', 'd', { req: 1 }), S('本次数据时间', '本次数据时间（报表截至）', 'h', { req: 1 }), S('采集时间', '采集时间 +', 'h'), S('报表状态', '报表状态', 's', { opts: ['已更新', '没更新', '暂停', '驳回', '授权掉了', '余额不足'] }), S('今日累计', '今日累计（元）', 'y', { req: 1 }), S('核实耗尽时间', '核实耗尽时间', 'h'), S('当日实际ROI', '当日实际 ROI', 'n'), S('可比日同点ROI', '可比日同点 ROI', 'n'), S('订单数', '订单数 +', 'n'), S('可比日同点曝光', '可比日同点曝光', 'n'), S('今日同点曝光', '今日同点曝光', 'n'), S('可比日不可比原因', '可比日不可比原因 +'), S('千展成本', '千展成本（元）', 'y'), S('点击成本', '点击成本（元）', 'y'), S('到店人数', '到店人数', 'n'), S('到店成本', '到店成本（元）', 'y'), S('消耗判断', '消耗判断', 'c'), S('异常证据或事件号', '异常证据或事件号'), S('来源', '来源', 't', { ro: 1 })] },
    { key: 'scans', title: 'SOC 盯盘（按计划词编号每次扫描一行）', sheet: 'SOC盯盘', cols: [S('计划词编号', '计划词编号', 't', { req: 1 }), S('日期', '日期', 'd', { req: 1 }), S('扫描时间', '扫描时间', 'h', { req: 1 }), S('当前大盘价', '当前大盘价（元）', 'y'), S('当日消耗', '当日消耗（元）', 'y'), S('统计状态', '统计状态', 's', { opts: ['已更新', '没更新', '无展示', '无位次'] }), S('本期占有率', '本期占有率', 'p'), S('本期位次', '本期位次', 'n'), S('报表统计周期', '报表统计周期'), S('大盘提醒', '大盘提醒', 'c'), S('零消耗建议', '零消耗建议', 'c'), S('份额或位次变化', '份额或位次变化', 'c'), S('复核意见或事件号', '复核意见或事件号'), S('来源', '来源', 't', { ro: 1 })] }] },
  { n: 7, key: 'tiaozheng', name: '调整和复查', parts: [
    { key: 'changes', title: '改动登记（一项改动一行；人在后台点完回来登记）', sheet: '预警与审批', cols: [S('事件编号', '事件编号'), S('日期', '日期', 'd', { req: 1 }), S('发现时间', '发现时间', 'h'), S('计划或词编号', '计划或词编号', 't', { req: 1 }), S('紧急程度', '紧急程度', 's', { opts: ['马上处理', '当班复查', '晨报里带'] }), S('异常证据与原因', '异常证据与原因', 'L'), S('拟改字段与单位', '拟改字段', 's', { opts: ['出价', '日预算', '目标ROI', '投放时段', '暂停', '恢复', '换素材', '其他'], req: 1 }), S('原值', '原值'), S('拟改值', '拟改值'), S('调价时大盘价', '改的那一刻大盘价（元）+', 'y'), S('临时', '白天临时提价 +', 's', { opts: ['是', '否'] }), S('负责人', '负责人'), S('审批结果', '审批结果', 's', { opts: ['待批', '批准', '驳回', '延后', '继续观察'] }), S('审批人', '审批人'), S('审批时间', '审批时间', 'h'), S('执行成功时间', '后台执行成功时间', 'h'), S('实际值与回执', '实际值与回执'), S('60分钟复查', '60 分钟复查'), S('首次结果', '首次结果'), S('90分钟复查', '90 分钟复查'), S('第二次结果', '第二次结果'), S('120分钟复查', '120 分钟复查'), S('最终结果', '最终结果'), S('流程检查', '流程检查', 'c'), S('后续决定及理由', '后续决定及理由', 'L')] }] },
  { n: 8, key: 'fupan', name: '复盘', parts: [
    { key: 'batches', title: '同批券核销（直播单独剔）', sheet: '核销与复盘', cols: [S('批次编号', '批次编号'), S('平台及来源', '平台及来源'), S('统计截至', '统计截至', 'd'), S('下单起日', '下单起日', 'd'), S('下单止日', '下单止日', 'd'), S('有效售券数', '有效售券数', 'n'), S('已核销张数', '已核销张数', 'n'), S('直播售券数', '其中直播售券 +', 'n'), S('直播核销数', '其中直播核销 +', 'n'), S('同批核销率', '同批核销率', 'c'), S('消耗', '消耗（元）', 'y'), S('成交额', '成交额（元）', 'y'), S('成交ROI', '成交 ROI', 'c'), S('核销额', '核销额（元）', 'y'), S('券到期日', '券到期日', 'd'), S('结清状态', '结清状态', 's', { opts: ['未结清', '已结清'] }), S('证据或待补数据', '证据或待补数据')] },
    { key: 'reviews', title: '复盘节点（第 7 / 14 / 15 天各交什么）', sheet: '核销与复盘', fixed: ['投前基准', '第 7 天', '第 14 天', '第 15 天'], cols: [S('复盘节点', '复盘节点'), S('周期起日', '周期起日', 'd'), S('周期止日', '周期止日', 'd'), S('小红书品牌搜索', '小红书品牌搜索', 'n'), S('抖音品牌搜索', '抖音品牌搜索', 'n'), S('点评美团搜索', '点评美团搜索', 'n'), S('到店桌数', '到店桌数', 'n'), S('实收', '实收（元）', 'y'), S('保本ROI', '保本 ROI', 'n'), S('数据来源', '数据来源'), S('客群变化', '客群变化', 'L'), S('内容结论', '内容结论', 'L'), S('达人选择', '达人选择', 'L'), S('套餐调整', '套餐调整', 'L'), S('下轮动作', '下轮动作', 'L'), S('负责人及复查日', '负责人及复查日')] }] }];
const PARTS = {}; for (const s of SCHEMA) for (const p of s.parts) PARTS[p.key] = Object.assign({ stage: s.n }, p);

/* 页面交来的一行 → 存的一行：元变分、数变数、空的不存（还没填） */
function clean(part, row) {
  const o = {}; for (const c of part.cols) { if (c.t === 'c' || c.ro) continue; let v = row[c.k]; if (v === undefined || v === null || String(v).trim() === '') continue; v = String(v).trim().slice(0, c.t === 'L' ? 800 : 120);
    if (c.t === 'y') { const f = R.fen(v); if (f === null) continue; o[c.k] = f; } else if (c.t === 'n' || c.t === 'p') { const n = Number(v.replace(/[,%，]/g, '')); if (!isFinite(n)) continue; o[c.k] = n; } else if (c.t === 'h') { const m = v.match(/^(\d{1,2})[:：](\d{2})$/); if (!m || +m[1] > 23 || +m[2] > 59) continue; o[c.k] = m[1].padStart(2, '0') + ':' + m[2]; } else if (c.t === 'd') { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) continue; o[c.k] = v; } else o[c.k] = v; }
  return o;
}

/* ---------- 演练数据：SOP 第 19 节华强北那个虚拟例子（全部是假设，页面明显标「演练」，永远不发消息） ---------- */
function drill(today) {
  const y = addD(today, -1), d0 = addD(today, -3);
  const words = [{ 计划词编号: 'W1', 计划编号: 'X-SOC1', 关键词: '华强北美食', 来源: '顾客原话', 地区: '深圳', 类型: '商圈词', 查询日期: d0, 搜索指数: 3200, 调研大盘价: 40, 开盘大盘价: 40, 开盘时间: `${d0} 14:00`, 本方出价: 40, 目标位置: '首位', 相关性: '相关', 素材编号与相关性: 'M1 相关' },
    { 计划词编号: 'W2', 计划编号: '', 关键词: '华强北夜宵', 来源: '顾客原话', 地区: '深圳', 类型: '场景词', 查询日期: d0, 搜索指数: 900, 调研大盘价: 35, 竞对或上下游词: '暂缓：晚市意图不如第一条' },
    { 计划词编号: 'W3', 计划编号: 'X-SOC1', 关键词: '深圳美食', 来源: '后台推荐', 地区: '深圳', 类型: '品类词', 查询日期: d0, 搜索指数: 25000, 开盘大盘价: 40, 开盘时间: `${d0} 14:00`, 本方出价: 40, 目标位置: '前三', 相关性: '不知道' }];
  const plans = [{ 计划编号: 'X-SOC1', 平台: '小红书', 计划类型: '搜索 SOC', 状态: '投放中', 有历史: '有', 日预算: 20000, 投放时段: '10:00–22:00', 出价模式: '手动', 出价: 40, 素材或词包: 'W1 W3', 预算来源与审批号: '小红书 250 里的 200（假设）' },
    { 计划编号: 'X-FEED1', 平台: '小红书', 计划类型: '信息流', 状态: '审核中', 有历史: '没有', 日预算: 5000, 预算来源与审批号: '补量预留（假设）' },
    { 计划编号: 'D-STD1', 平台: '抖音', 计划类型: '标准推广·互动', 状态: '投放中', 有历史: '有', 日预算: 18000 },
    { 计划编号: 'D-ALL1', 平台: '抖音', 计划类型: '全域推广', 状态: '投放中', 有历史: '有', 日预算: 12000, 出价模式: '手动目标 ROI', 目标ROI: 20, 昨日实际ROI: 16, 调前最高ROI: 18 }];
  const sn = (p, t, v, o) => Object.assign({ 计划编号: p, 日期: today, 本次数据时间: t, 采集时间: t, 报表状态: '已更新', 今日累计: v, 来源: '演练' }, o || {});
  const snaps = [sn('X-SOC1', '15:00', 9800), sn('X-SOC1', '16:00', 14100), sn('X-SOC1', '17:00', 20000),
    sn('D-STD1', '16:00', 8600), sn('D-STD1', '16:30', 8600), sn('D-STD1', '17:00', 8600, { 可比日同点曝光: 10000, 今日同点曝光: 7600 }),
    sn('D-ALL1', '17:00', 6100, { 当日实际ROI: 17.9, 可比日同点ROI: 18, 订单数: 12 }),
    sn('X-SOC1', '23:30', 19000, { 日期: y, 本次数据时间: '23:30', 采集时间: '23:30' })];
  const sc = (w, t, mk, o) => Object.assign({ 计划词编号: w, 日期: today, 扫描时间: t, 当前大盘价: mk, 统计状态: '已更新', 来源: '演练' }, o || {});
  const scans = [sc('W1', '14:30', 41), sc('W1', '15:30', 42), sc('W1', '16:40', 44),
    sc('W1', '09:00', 40, { 日期: y, 当日消耗: 5200, 本期占有率: 70, 本期位次: 1, 报表统计周期: addD(today, -2) }), sc('W1', '09:00', 41, { 当日消耗: 6100, 本期占有率: 50, 本期位次: 2, 报表统计周期: y }),
    sc('W3', '09:00', 40, { 日期: y, 当日消耗: 0, 报表统计周期: y })];
  const changes = [{ 事件编号: 'E1', 日期: today, 发现时间: '15:30', 计划或词编号: 'W1', 紧急程度: '当班复查', 异常证据与原因: '大盘 0.40 → 0.42；内容相关、位次没到首位、消耗下降（演练假设）', 拟改字段与单位: '出价', 原值: '0.40', 拟改值: '0.46', 调价时大盘价: 42, 临时: '是', 负责人: '投手（假设）', 审批结果: '批准', 审批人: '林总（演练）', 审批时间: '16:00', 执行成功时间: '16:10', 实际值与回执: '0.46' }];
  return { drill: true, title: '演练 · 华强北一轮（SOP 第 19 节的虚拟例子）', sec: {
    store: { 门店: '深圳华强北燕南店', 城市与商圈: '深圳 华强北', 主目标: '补工作日晚市（假设）', 首发日期: d0, 预算范围: '两平台 800 元，首批 750、留 50（假设）', 晚峰开始: '16:00', 晚峰结束: '20:00', 午峰开始: '10:00', 午峰结束: '13:00', 可接桌数: 20, 推广负责人: '投手（假设）' },
    auth: [{ 平台: '小红书灵犀', 可用报表及时间: '缺权限', 待补项目与负责人: '要一年广告费满 30 万才开' }],
    crowd: [{ 调研来源: '小红书灵犀', 证据或缺口: '缺权限' }, { 调研来源: '线下观察', 需求或机会客群: '顾客会问菜单、价格、地铁、排队和停车' }],
    caps: [{ 平台: '小红书', 获批上限: 25000, 预算日期: today }, { 平台: '抖音', 获批上限: 30000, 预算日期: today }],
    words, plans, snaps, scans, changes,
    mats: [{ 素材编号: 'M1', 平台: '小红书', 内容来源: '达人', 达人或账号: '（假设）', 授权到期日: addD(today, 20), 对应关键词: '华强北美食', 阅读次数: 10000, 阅读后搜索次数: 100 }, { 素材编号: 'M2', 平台: '小红书', 内容来源: '素人', 阅读次数: 2000, 阅读后搜索次数: 60 }],
    batches: [{ 批次编号: 'B1', 平台及来源: '抖音团购（假设）', 有效售券数: 100, 已核销张数: 56, 直播售券数: 20, 直播核销数: 4, 结清状态: '未结清' }],
    be: { 券均价: 10000, 单券毛利: 5000, 佣金率: 10, 核销率: 50, 门店系数: 0.7, 广告消耗: 100000, 达人固定费: 40000, 归因支付金额: 800000 } } };
}

function createTl({ dataDir, log, on, notify }) {
  const DIR = path.join(dataDir, 'tl'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(DIR, 'state.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  const saveSt = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { } };
  const cf = id => path.join(DIR, 'c-' + id + '.json');
  const load = id => { if (!/^[a-z0-9]{4,24}$/.test(String(id || ''))) return null; try { return JSON.parse(fs.readFileSync(cf(id), 'utf8')); } catch (e) { return null; } };
  const save = c => { c.at = Date.now(); const t = cf(c.id) + '.tmp'; fs.writeFileSync(t, JSON.stringify(c)); fs.renameSync(t, cf(c.id)); };
  const all = () => { let L = []; try { L = fs.readdirSync(DIR).filter(f => /^c-[a-z0-9]+\.json$/.test(f)).map(f => load(f.slice(2, -5))).filter(Boolean); } catch (e) { } return L.filter(c => !c.hide).sort((a, b) => (a.drill ? 1 : 0) - (b.drill ? 1 : 0) || b.created - a.created); };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function blank(o) { const c = { id: newId(), created: Date.now(), title: '', drill: false, sec: {}, events: {} }; for (const p of Object.values(PARTS)) c.sec[p.key] = p.form ? {} : (p.fixed ? p.fixed.map(v => ({ [p.cols[0].k]: v })) : []); return Object.assign(c, o || {}); }

  /* ---------- 盯盘：把一份档案现在的读数过一遍规则 ---------- */
  function evaluate(c, t) {
    const now = t || Date.now(), today = ymd(now), nowMin = minOf(now), sec = c.sec || {}, so = sec.store || {};
    const peaks = R.peaksOf({ lunch: [so.午峰开始 || R.PEAK0.lunch[0], so.午峰结束 || R.PEAK0.lunch[1]], dinner: [so.晚峰开始 || R.PEAK0.dinner[0], so.晚峰结束 || R.PEAK0.dinner[1]], dinnerWeekend: so.周末晚峰结束 || (so.晚峰结束 ? '' : R.PEAK0.dinnerWeekend), night: [so.夜宵开始 || '', so.夜宵结束 || ''] }, today);
    const store = so.门店 || '没填门店', out = [], plans = (sec.plans || []).filter(p => p.计划编号), snaps = sec.snaps || [], words = sec.words || [], scans = sec.scans || [], changes = sec.changes || [], mats = sec.mats || [];
    const add = (rule, o) => { const f = Object.assign({ rule, store, level: R.RULE_LV[rule] || 'shift' }, o); f.key = R.eventKey(f); out.push(f); };
    const pSnaps = (id, d) => snaps.filter(s => s.计划编号 === id && s.日期 === d && s.本次数据时间).sort((a, b) => (a.本次数据时间 + (a.采集时间 || '')).localeCompare(b.本次数据时间 + (b.采集时间 || '')));
    const live = plans.filter(p => R.planGate({ status: p.状态 }, today).live), lastOf = id => { const L = pSnaps(id, today); return L[L.length - 1]; };
    const shop = { budget: live.reduce((a, p) => a + (p.日预算 || 0), 0), spent: live.reduce((a, p) => a + ((lastOf(p.计划编号) || {}).今日累计 || 0), 0) };
    const plansOut = {};
    for (const p of plans) {
      const L = pSnaps(p.计划编号, today), mx = mats.filter(m => m.授权到期日 && String(m.投放计划及用途 || '').includes(p.计划编号)).map(m => m.授权到期日).sort()[0];
      const stMap = { 暂停: '暂停', 驳回: '驳回' }, S2 = L.map(s => ({ at: R.hm(s.采集时间 || s.本次数据时间), dataAt: R.hm(s.本次数据时间), spent: s.今日累计 === undefined ? null : s.今日累计, status: stMap[s.报表状态] || '投放中' }));
      const last = L[L.length - 1] || {};
      const r = R.judgePlan({ id: p.计划编号, name: p.计划编号, status: p.状态, hist: p.有历史 === '有', budget: p.日预算, exhaustAt: (L.filter(s => s.核实耗尽时间).pop() || {}).核实耗尽时间, matExpire: mx }, S2, { date: today, now: nowMin, peaks, shop: shop.budget ? shop : null, auth: last.报表状态 === '授权掉了' ? false : undefined, balance: last.报表状态 === '余额不足' ? 0 : undefined });
      plansOut[p.计划编号] = { state: r.state, why: r.why, pace: r.pace, last: last.本次数据时间 ? `${last.本次数据时间} ${R.yuan(last.今日累计)}` : '' };
      for (const f of r.findings) if (f.level !== 'info' || f.rule === 'R01') add(f.rule, { plat: p.平台, plan: p.计划编号, obj: '', level: f.level === 'watch' || f.level === 'info' ? f.level : f.level === 'check' ? 'shift' : R.RULE_LV[f.rule], text: f.text, dataAt: f.facts && f.facts.dataAt, sig: f.text, cycle: today });
      /* R06 抖音互动计划曝光、R07 全域 ROI：用这条计划今天最后一次填了的那组数 */
      const e = L.filter(s => s.可比日同点曝光 !== undefined || s.今日同点曝光 !== undefined).pop();
      if (e && /互动/.test(p.计划类型 || '')) { const x = R.exposureDrop({ prev: e.可比日同点曝光, cur: e.今日同点曝光, comparable: e.可比日不可比原因 ? false : undefined, why: e.可比日不可比原因 }); if (x.calc && x.alert) add('R06', { plat: p.平台, plan: p.计划编号, text: `${x.text}（${e.本次数据时间}），达到 20% 提醒线`, dataAt: R.hm(e.本次数据时间), sig: x.drop, cycle: today }); }
      const ro = L.filter(s => s.当日实际ROI !== undefined && s.可比日同点ROI !== undefined).pop();
      if (ro) { const x = R.roiDrop({ prev: { roi: ro.可比日同点ROI }, cur: { roi: ro.当日实际ROI, orders: ro.订单数 }, target: p.目标ROI }); if (x.calc && x.alert) add('R07', { plat: p.平台, plan: p.计划编号, text: x.text, small: x.small, dataAt: R.hm(ro.本次数据时间), sig: ro.当日实际ROI, cycle: today }); }
    }
    /* 小红书逐词：R10 大盘出价（调价后换基准）、R08 整天没消耗、R09 占有率和位次 */
    const execs = changes.filter(x => x.执行成功时间 && x.日期);
    const wordsOut = {};
    for (const w of words.filter(w => w.计划编号 && w.计划词编号)) {
      const plan = plans.find(p => p.计划编号 === w.计划编号) || {}, gate = R.planGate({ status: plan.状态 }, today);
      const myCh = execs.filter(x => x.计划或词编号 === w.计划词编号 || x.计划或词编号 === w.计划编号 + '/' + w.计划词编号);
      const bidCh = myCh.filter(x => x.拟改字段与单位 === '出价');
      const own = R.effectiveBid(w.本方出价 === undefined ? null : w.本方出价, bidCh.map(x => ({ field: '出价', execAt: x.日期 + ' ' + x.执行成功时间, newVal: R.fen(x.实际值与回执) !== null ? R.fen(x.实际值与回执) : R.fen(x.拟改值) })));
      const sc = scans.filter(s => s.计划词编号 === w.计划词编号 && s.日期 && s.扫描时间).sort((a, b) => (a.日期 + a.扫描时间).localeCompare(b.日期 + b.扫描时间));
      const bw = R.bidWatch({ openBid: w.开盘大盘价 === undefined ? null : w.开盘大盘价, adjusts: bidCh.filter(x => x.调价时大盘价 !== undefined).map(x => ({ at: absMin(x.日期, x.执行成功时间), market: x.调价时大盘价 })), scans: sc.filter(s => s.当前大盘价 !== undefined).map(s => ({ at: absMin(s.日期, s.扫描时间), market: s.当前大盘价 })) });
      const lastBid = bw.rows.filter(x => x.act !== 'rebase').pop();
      wordsOut[w.计划词编号] = { open: w.开盘大盘价, base: bw.ok ? bw.base : null, own, trial: own !== null && own !== undefined ? R.socTrial(own) : null, last: lastBid ? lastBid.text : '', rows: bw.rows };
      if (!gate.live) continue;
      if (!bw.ok) { add('R10', { plat: '小红书', plan: w.计划编号, obj: w.关键词, level: 'shift', text: bw.why, sig: 'nobase', cycle: 'nobase' }); }
      else if (bw.event && lastBid) { const ev = bw.event; add('R10', { plat: '小红书', plan: w.计划编号, obj: w.关键词, text: `${w.关键词}：${lastBid.text}（基准 ${R.yuan(bw.base)}${bw.base !== bw.open ? `，调价时的大盘价；开盘 ${R.yuan(bw.open)}` : '，开盘大盘价'}）；本方生效价 ${R.yuan(own)}。请核同段消耗、目标位次和笔记相关性`, sig: ev.dir + ev.market, cycle: 'b' + bw.base }); }
      const y = addD(today, -1), ys = sc.filter(s => s.日期 === y && s.当日消耗 !== undefined).pop();
      if (ys) { const z = R.wordZero({ spent: ys.当日消耗, dayOver: true, relevance: w.相关性, own }); if (z.alert) add('R08', { plat: '小红书', plan: w.计划编号, obj: w.关键词, text: `${w.关键词}（${y}）${z.text}`, sig: z.act, cycle: y }); }
      const ss = sc.filter(s => s.统计状态 === '已更新' && (s.本期占有率 !== undefined || s.本期位次 !== undefined)), a = ss[ss.length - 2], b = ss[ss.length - 1];
      if (a && b) { const z = R.socChange({ prevShare: a.本期占有率, curShare: b.本期占有率, prevRank: a.本期位次, curRank: b.本期位次 }); if (z.alert) add('R09', { plat: '小红书', plan: w.计划编号, obj: w.关键词, text: `${w.关键词}：${z.text}（${b.报表统计周期 || b.日期}）`, sig: z.text, cycle: b.报表统计周期 || b.日期 }); }
    }
    /* R13 调整和夜间风险 + 调价后 60/90/120 分钟反馈；1 小时内不再动同一个对象 */
    const chOut = [];
    changes.forEach((x, i) => {
      const flow = [];
      if (x.审批结果 === '批准' && x._ver && x._ver !== R.verOf({ obj: x.计划或词编号, field: x.拟改字段与单位, oldVal: x.原值, newVal: x.拟改值 })) flow.push('批准之后参数又变了，旧批准作废，退回重审');
      if (x.执行成功时间 && x.审批结果 !== '批准') flow.push('没批准就登记了执行，请核对');
      if (x.执行成功时间 && x.实际值与回执 && x.拟改值 && String(x.实际值与回执).trim() !== String(x.拟改值).trim()) flow.push(`后台实际值 ${x.实际值与回执} 和拟改值 ${x.拟改值} 对不上`);
      const twice = changes.filter((z, j) => j < i && z.执行成功时间 && z.计划或词编号 === x.计划或词编号 && z.日期 === x.日期).pop();
      if (twice && x.执行成功时间 && R.hm(x.执行成功时间) - R.hm(twice.执行成功时间) < 60 && R.hm(x.执行成功时间) >= R.hm(twice.执行成功时间)) flow.push(`${twice.执行成功时间} 刚改过同一个对象，1 小时内又改了`);
      const due = x.执行成功时间 && x.日期 === today ? R.reviewSlots(x.执行成功时间).filter(s => nowMin >= s.at && !x[s.k + '分钟复查']) : [];
      for (const s of due) add('R13', { plat: (plans.find(p => p.计划编号 === x.计划或词编号) || {}).平台 || '小红书', plan: x.计划或词编号, obj: x.拟改字段与单位, level: 'shift', kind: 'review', text: feedback(c, x, s.k, today), sig: 'rv' + s.k, cycle: x.日期 + x.执行成功时间 + '-' + s.k });
      if (x.临时 === '是' && x.执行成功时间 && x.日期 === today && so.收市复核时间 && nowMin >= R.hm(so.收市复核时间) && !/复核|恢复|保持/.test(x.后续决定及理由 || '')) add('R13', { plat: '小红书', plan: x.计划或词编号, obj: x.拟改字段与单位, text: `白天临时提的价（${x.原值} → ${x.拟改值}）到收市还没复核：请决定恢复还是保持，不会自动恢复`, sig: 'night', cycle: x.日期 });
      if (flow.length && x.日期 >= addD(today, -1)) add('R13', { plat: '', plan: x.计划或词编号, obj: x.拟改字段与单位, text: flow.join('；'), sig: flow.join(), cycle: x.日期 + i });
      const lock = x.执行成功时间 && x.日期 === today ? R.canAdjust(x.执行成功时间, nowMin) : { ok: true };
      chOut.push({ i, flow, lock: lock.ok ? '' : lock.why, slots: x.执行成功时间 ? R.reviewSlots(x.执行成功时间).map(s => ({ k: s.k, at: R.hhmm(s.at), done: !!x[s.k + '分钟复查'] })) : [] });
    });
    /* 没填的必填项 */
    const miss = [];
    for (const s of SCHEMA) for (const p of s.parts) { const req = p.cols.filter(c2 => c2.req); if (!req.length) continue; if (p.form) { const v = sec[p.key] || {}; const m = req.filter(c2 => v[c2.k] === undefined).map(c2 => c2.l.replace(/[（(].*$/, '').replace(' +', '')); if (m.length) miss.push({ stage: s.n, part: p.key, text: `${s.name}：${m.join('、')} 还没填` }); } else { (sec[p.key] || []).forEach((row, i) => { if (!Object.keys(row).length) return; const m = req.filter(c2 => row[c2.k] === undefined).map(c2 => c2.l.replace(/[（(].*$/, '').replace(' +', '')); if (m.length) miss.push({ stage: s.n, part: p.key, text: `${s.name} · ${p.title.replace(/（.*$/, '')} 第 ${i + 1} 行：${m.join('、')} 还没填` }); }); } }
    for (const w of words.filter(w => w.计划编号)) { if (w.开盘大盘价 === undefined) miss.push({ stage: 3, part: 'words', text: `入选词「${w.关键词 || w.计划词编号}」没有开盘大盘价：建计划那一刻的价要补上（不能用今天的价代替）` }); if (!w.目标位置) miss.push({ stage: 3, part: 'words', text: `入选词「${w.关键词 || w.计划词编号}」没有目标位次` }); }
    /* 预算：平台 → 计划两层，分超了要拦（T04） */
    const capOut = (sec.caps || []).map(cp => { const sumP = plans.filter(p => (p.平台 === cp.平台 || (cp.平台 === '抖音' && p.平台 === '抖音')) && ['投放中', '审核中', '已提交', '草案'].includes(p.状态)).map(p => p.日预算 || 0); const r = R.budgetCheck(cp.获批上限 === undefined ? null : cp.获批上限, sumP); return { 平台: cp.平台, sum: r.sum === undefined ? sumP.reduce((a, b) => a + b, 0) : r.sum, left: r.left, ok: r.ok, why: r.why }; });
    capOut.filter(x => !x.ok && x.why && /超过/.test(x.why)).forEach(x => miss.push({ stage: 5, part: 'caps', text: `${x.平台}：${x.why}` }));
    /* 复盘 / 内容的计算列 */
    const calc = { mats: mats.map(m => { const s1 = R.sybNotes([{ id: m.素材编号, reads: m.阅读次数, searches: m.阅读后搜索次数 }]).per[0]; const s2 = R.seedRatio(m.种草搜次数, m.播放次数); return { 搜阅比: s1.calc ? s1.pct + '%' : s1.why, 种草搜占比: s2.calc ? s2.pct + '%' : s2.why }; }),
      sybAll: R.sybNotes(mats.filter(m => m.平台 === '小红书').map(m => ({ id: m.素材编号, reads: m.阅读次数, searches: m.阅读后搜索次数 }))).total,
      batches: (sec.batches || []).map(b => { const r = R.redemption({ sold: b.有效售券数, used: b.已核销张数, liveSold: b.直播售券数, liveUsed: b.直播核销数 }); return { 同批核销率: r.calc ? (r.text || r.all + '%') : r.why, 成交ROI: b.消耗 && b.成交额 !== undefined ? Math.round(b.成交额 / b.消耗 * 100) / 100 : '缺消耗或成交额' }; }),
      be: (() => { const b = sec.be || {}; const r = R.breakEven({ price: b.券均价, gross: b.单券毛利, commission: b.佣金率, redeem: b.核销率, coef: b.门店系数, ad: b.广告消耗, kol: b.达人固定费, paid: b.归因支付金额 }); return r; })(),
      milestones: R.milestones(so.首发日期, today), routes: R.routesState((sec.crowd || []).filter(r => r.调研来源 && R.ROUTES6.includes(r.调研来源)).map(r => ({ src: r.调研来源, state: /缺/.test(r.证据或缺口 || '') ? '缺权限' : (Object.keys(r).length > 1 ? '已查' : '没查') }))) };
    return { today, now: R.hhmm(nowMin), peaks: peaks.map(p => ({ name: p.name, from: R.hhmm(p.from), to: R.hhmm(p.to % 1440) })), every: R.scanEvery(peaks, nowMin), findings: out, plans: plansOut, words: wordsOut, changes: chOut, miss, caps: capOut, calc };
  }
  /* 调价后反馈：旧值、新值、当时和现在的大盘、之后新增消耗、有没有新数据 */
  function feedback(c, x, k, today) {
    const sec = c.sec || {}, so = sec.store || {}, w = (sec.words || []).find(z => z.计划词编号 === x.计划或词编号), planId = w ? w.计划编号 : x.计划或词编号;
    const L = (sec.snaps || []).filter(s => s.计划编号 === planId && s.日期 === today && s.本次数据时间).sort((a, b) => a.本次数据时间.localeCompare(b.本次数据时间)), t0 = R.hm(x.执行成功时间);
    const before = L.filter(s => R.hm(s.本次数据时间) <= t0).pop(), after = L.filter(s => R.hm(s.本次数据时间) > t0).pop();
    const mk = w ? (sec.scans || []).filter(s => s.计划词编号 === w.计划词编号 && s.日期 === today && s.当前大盘价 !== undefined).sort((a, b) => a.扫描时间.localeCompare(b.扫描时间)).pop() : null;
    const head = `【调价后 ${k} 分钟】${so.门店 || ''} · ${w ? w.关键词 : planId} · ${x.拟改字段与单位} ${x.原值 || '?'} → ${x.拟改值 || '?'}，后台 ${x.执行成功时间} 执行成功${x.实际值与回执 ? `（回执 ${x.实际值与回执}）` : ''}。`;
    const m = mk ? `现在大盘 ${R.yuan(mk.当前大盘价)}（${mk.扫描时间}）${x.调价时大盘价 !== undefined ? `，调价时 ${R.yuan(x.调价时大盘价)}` : ''}。` : '这之后还没扫到大盘价。';
    const s = after && before ? `计划 ${planId} ${x.执行成功时间} 以来新增消耗 ${R.yuan(after.今日累计 - before.今日累计)}（数据截至 ${after.本次数据时间}）。` : '这之后还没有新的消耗数据：标延迟，不能判调整失败。';
    const tail = k === 60 ? '请核后台是否生效。' : k === 90 ? '请比调前调后等长时段的消耗、曝光、点击、位次；证据不足继续观察。' : '请汇总两小时变化和预算余量，决定保持、换素材、继续调或恢复（再改要重新登记、重新计时）。';
    return head + m + s + tail;
  }

  /* ---------- 事件：同一件事只报一次，持续的只更新；恢复后再发生算新事件 ---------- */
  function syncEvents(c, ev, t) {
    const E = c.events = c.events || {}, seen = new Set(), send = [];
    for (const f of ev.findings) {
      if (f.level === 'info' || f.level === 'watch') continue;
      const key = R.eventKey(f); seen.add(key); const o = E[key];
      if (!o || o.closed) { E[key] = { key, rule: f.rule, level: f.level, plat: f.plat, plan: f.plan, obj: f.obj, text: f.text, sig: String(f.sig), first: t, last: t, open: true, n: 1, sent: 0 }; send.push(E[key]); }
      else { o.last = t; o.text = f.text; if (String(f.sig) !== o.sig) { o.sig = String(f.sig); o.n++; o.sent = 0; o.upd = 1; send.push(o); } }
    }
    for (const o of Object.values(E)) if (o.open && !seen.has(o.key) && !o.claimed) { o.open = false; o.closed = t; o.closeWhy = '规则不再触发（恢复或数据变了）'; }
    for (const [k, o] of Object.entries(E)) if (!o.open && o.closed && t - o.closed > 14 * 864e5) delete E[k];
    return send;
  }
  const msgOf = (c, o) => `【${R.LEVEL[o.level] || '提醒'}${o.upd ? ' · 更新' : ''}】${(c.sec.store || {}).门店 || c.title || ''} · ${o.plat || ''}${o.plan ? ' · ' + o.plan : ''}${o.obj ? ' · ' + o.obj : ''}（${o.rule}）\n${o.text}\n这是提醒，系统没有动任何投放；处理完回投流 Agent 登记：work.yesyueji.com/cockpit/tl`;

  let busy = false;
  async function tick(t) {
    const now = t || Date.now(); if (busy) return; busy = true;
    try {
      for (const c of all()) {
        const ev = evaluate(c, now), send = syncEvents(c, ev, now);
        if (!c.drill && on() && notify) for (const o of send) { try { await notify(msgOf(c, o)); o.sent = Date.now(); o.err = ''; } catch (e) { o.err = String(e.message || e).slice(0, 120); o.errAt = Date.now(); log('[投流Agent] 提醒没发出去：' + o.err); } }
        if (c.drill || !on()) for (const o of send) if (!o.sent) o.err = c.drill ? '演练档案，不发消息' : '投流 Agent 盯盘开关关着，没发';
        save(c);
      }
      const bj = bjNow(now), today = ymd(now);
      if (bj.getUTCHours() === 8 && st.morning !== today && on() && notify) { const txt = morning(now); st.morning = today; saveSt(); if (txt) { try { await notify(txt); st.morningErr = ''; } catch (e) { st.morningErr = String(e.message || e).slice(0, 120); } saveSt(); } }
    } catch (e) { log('[投流Agent] 盯盘出错：' + e.message); } finally { busy = false; }
  }
  /* 8:00 晨报里投流那一段：昨天全天和今天 0–8 点分开，没结的事、今天要复查的、哪些数还没回来 */
  function morning(t) {
    const now = t || Date.now(), today = ymd(now), y = addD(today, -1), L = [];
    for (const c of all().filter(c => !c.drill)) {
      const sec = c.sec || {}, plans = (sec.plans || []).filter(p => p.计划编号 && ['投放中', '暂停', '驳回'].includes(p.状态)); if (!plans.length && !Object.values(c.events || {}).some(o => o.open)) continue;
      const last = (id, d) => (sec.snaps || []).filter(s => s.计划编号 === id && s.日期 === d && s.今日累计 !== undefined).sort((a, b) => a.本次数据时间.localeCompare(b.本次数据时间)).pop();
      L.push(`▍${(sec.store || {}).门店 || c.title}`);
      L.push('昨天全天：' + (plans.map(p => { const s = last(p.计划编号, y); return `${p.计划编号} ${s ? R.yuan(s.今日累计) + (p.日预算 ? `/${R.yuan(p.日预算)}` : '') + `（截至 ${s.本次数据时间}）` : '没回来'}`; }).join('；') || '没有在投计划'));
      L.push('今天 0–8 点：' + (plans.map(p => { const s = last(p.计划编号, today); return `${p.计划编号} ${s ? R.yuan(s.今日累计) + `（截至 ${s.本次数据时间}）` : '还没数'}`; }).join('；')));
      const open = Object.values(c.events || {}).filter(o => o.open); if (open.length) L.push(`没结的事 ${open.length} 件：` + open.slice(0, 6).map(o => `${o.rule} ${o.obj || o.plan || ''}`).join('、'));
      const rv = (sec.changes || []).filter(x => x.执行成功时间 && x.日期 === y && !x['120分钟复查']); if (rv.length) L.push(`昨天调的 ${rv.length} 项还没做完 120 分钟复查`);
      const tmp = (sec.changes || []).filter(x => x.临时 === '是' && x.日期 === y && !/复核|恢复|保持/.test(x.后续决定及理由 || '')); if (tmp.length) L.push(`昨天白天临时提价 ${tmp.length} 项还没复核`);
      const ev = evaluate(c, now); L.push(`今天高峰：${ev.peaks.map(p => `${p.name} ${p.from}–${p.to}`).join('、')}`);
    }
    if (!L.length) return '';
    return ['【08:00 晨报 · 投流】只列事实，系统没有动任何投放。', ...L, '详情：work.yesyueji.com/cockpit/tl'].join('\n');
  }

  /* ---------- 采集（只读）：插件只读登记在「投放中」的小红书计划和它们的词；没有在投计划时一次都不读 ---------- */
  const BID_FIELD = '', BID_UNIT = 'yuan'; /* 见 ingest 里的说明 */
  function liveWords() { const out = []; for (const c of all().filter(c => !c.drill)) { const sec = c.sec || {}; const live = new Set((sec.plans || []).filter(p => p.状态 === '投放中' && p.平台 === '小红书').map(p => p.计划编号)); for (const w of sec.words || []) if (w.计划编号 && live.has(w.计划编号) && w.关键词) out.push({ c: c.id, wid: w.计划词编号, kw: w.关键词 }); } return out; }
  /* 准备包「让插件去查词」（12-19，林总点了才查一次）：在聚光关键词规划工具里以词推词，查候选词的月搜索量和参考出价。不受开关 30 管（只在点的时候读一次），10 分钟一份 */
  function prepNeed() {
    const now = Date.now();
    for (const c of all().filter(c => !c.drill)) { const k = c.prep && c.prep.kw; if (!k || !k.req || k.at >= k.req) continue; if (k.lock && now - k.lock < 10 * 60e3) continue; if ((k.tries || 0) >= 3) continue;
      k.lock = now; k.tries = (k.tries || 0) + 1; save(c); return { ok: true, need: true, kind: 'prep', id: c.id, seeds: (k.seeds || []).slice(0, 30) }; }
    return null;
  }
  function need(q) {
    const pn = prepNeed(); if (pn) return pn;
    if (!on()) return { ok: true, need: false, why: '投流 Agent 盯盘开关关着' };
    const L = liveWords(); if (!L.length) return { ok: true, need: false, why: '没有登记在「投放中」的小红书计划，不去读' };
    const now = Date.now(); st.bid = st.bid || {}; const dev = String(q.dev || '').slice(0, 24);
    if (st.bid.failAt && now - st.bid.failAt < 60 * 60e3 && st.bid.login) return { ok: true, need: false, why: '上次读的时候没登录聚光，1 小时后再看' };
    const gap = (st.bid.gap || 45) * 60e3; if (st.bid.okAt && now - st.bid.okAt < gap) return { ok: true, need: false, why: '大盘价 30–60 分钟读一次，还没到时间' };
    if (st.bid.lock && now - st.bid.lock < 10 * 60e3) return { ok: true, need: false, why: '别的电脑正在读' };
    st.bid.lock = now; st.bid.dev = dev; saveSt();
    return { ok: true, need: true, kind: 'bid', words: [...new Set(L.map(x => x.kw))].slice(0, 20) };
  }
  function ingest(j) {
    if (j.kind === 'prep') { const c = load(String(j.id || '')); if (!c || !c.prep || !c.prep.kw) return { ok: false, error: '没有这份档案' }; const k = c.prep.kw; k.lock = 0;
      if (j.err) { k.err = String(j.err).slice(0, 200); save(c); log('[投流Agent] 插件查词没成：' + k.err); return { ok: false }; }
      const W = {}; for (const x of (j.words || []).slice(0, 600)) { const kw = String(x.kw || '').slice(0, 40); if (!kw) continue; const o = W[kw] || { kw, monthpv: null, bid: null, rec: !!x.rec, from: String(x.from || '').slice(0, 20) }; if (x.monthpv != null && !isNaN(+x.monthpv)) o.monthpv = +x.monthpv; if (!x.rec) o.rec = false;
        if (BID_FIELD && x.cand && x.cand[BID_FIELD] != null && !isNaN(+x.cand[BID_FIELD])) o.bid = BID_UNIT === 'fen' ? Math.round(+x.cand[BID_FIELD]) / 100 : +x.cand[BID_FIELD]; W[kw] = o; }
      k.words = Object.values(W); k.at = Date.now(); k.err = ''; k.keys = (j.keys || []).slice(0, 60).map(z => String(z).slice(0, 40)); save(c); log(`[投流Agent] 插件查词：${c.id} ${k.words.length} 个词`); return { ok: true, text: `查到 ${k.words.length} 个词` }; }
    st.bid = st.bid || {}; st.bid.lock = 0; st.bid.v = String(j.v || '').slice(0, 12); st.bid.dev = String(j.dev || '').slice(0, 24);
    if (j.err) { st.bid.failAt = Date.now(); st.bid.err = String(j.err).slice(0, 200); st.bid.login = /登录/.test(st.bid.err); saveSt(); log('[投流Agent] 插件没读到大盘价：' + st.bid.err); return { ok: false }; }
    /* 大盘出价在返回里叫什么，12-18 晚还没在登录着的聚光里核对过：核对之前（BID_FIELD 空着）只把像出价的栏位和样例记下来给页面看，不当大盘价用、不报提醒。
       核对好以后把字段名写进 BID_FIELD；那一栏要是「分」不是「元」，BID_UNIT 改成 'fen'。 */
    st.bid.keys = (j.keys || []).map(k => String(k).slice(0, 40)).slice(0, 60); st.bid.sample = (j.words || []).slice(0, 5).map(x => ({ kw: String(x.kw || '').slice(0, 40), found: !!x.found, cand: Object.fromEntries(Object.entries(x.cand || {}).slice(0, 12).map(([k, v]) => [String(k).slice(0, 40), +v])) }));
    const got = {}; if (BID_FIELD) for (const x of j.words || []) { const kw = String(x.kw || '').slice(0, 40), raw = (x.cand || {})[BID_FIELD]; if (!kw || raw === undefined || raw === null || isNaN(+raw)) continue; const f = BID_UNIT === 'fen' ? Math.round(+raw) : R.fen(raw); if (f !== null) got[kw] = { bid: f, field: BID_FIELD }; }
    if (!BID_FIELD) { st.bid.okAt = Date.now(); st.bid.failAt = 0; st.bid.err = ''; st.bid.login = false; st.bid.n = 0; st.bid.unverified = true; st.bid.gap = 30 + Math.floor(Math.random() * 31); saveSt(); log('[投流Agent] 插件读回了关键词数据，但大盘出价那一栏还没核对，先只记下来不用'); return { ok: true, text: '读到了，但出价那一栏还没核对，先只记下来' }; }
    st.bid.unverified = false;
    const now = Date.now(), d = ymd(now), hmS = R.hhmm(minOf(now)); let n = 0;
    for (const c of all().filter(c => !c.drill)) { let ch = false; for (const x of liveWords().filter(z => z.c === c.id)) { const g = got[x.kw]; if (!g) continue; c.sec.scans = c.sec.scans || []; c.sec.scans.push({ 计划词编号: x.wid, 日期: d, 扫描时间: hmS, 当前大盘价: g.bid, 统计状态: '已更新', 来源: `插件 ${st.bid.dev} v${st.bid.v}（${g.field}）` }); n++; ch = true; } if (ch) { c.sec.scans = c.sec.scans.slice(-3000); save(c); } }
    const miss = (j.words || []).length ? Object.keys(got).length : 0; st.bid.okAt = now; st.bid.failAt = 0; st.bid.err = ''; st.bid.login = false; st.bid.n = n; st.bid.gap = 30 + Math.floor(Math.random() * 31); saveSt();
    log(`[投流Agent] 大盘价读到 ${miss} 个词，记了 ${n} 行`); return { ok: true, text: `大盘价 ${miss} 个词、记了 ${n} 行` };
  }

  /* ---------- 页面接口 ---------- */
  const brief = c => { const ev = evaluate(c); const todo = ev.findings.filter(f => f.level !== 'info' && f.level !== 'watch'); return { id: c.id, title: c.title, drill: !!c.drill, store: (c.sec.store || {}).门店 || '', first: (c.sec.store || {}).首发日期 || '', created: c.created, at: c.at, open: todo.length, due: todo.filter(f => f.kind === 'review').length, miss: ev.miss.length, plans: (c.sec.plans || []).length }; };
  function count() { let n = 0; for (const c of all().filter(c => !c.drill)) n += brief(c).open; return n; }
  async function api(sub, q, body, extra) {
    if (sub === 'schema') return { ok: true, schema: SCHEMA };
    if (sub === 'list') return { ok: true, on: on(), list: all().map(c => Object.assign(brief(c), { prog: CO.progress(c.course, c.sec, ymd(Date.now())) })), bid: st.bid || {}, probe: st.probe || null, morning: st.morning || '', morningErr: st.morningErr || '', stores: STORES.filter(s => !CLOSED.test(s)) };
    if (sub === 'count') return { ok: true, n: count() };
    if (sub === 'course') return { ok: true, phases: CO.PHASES, steps: CO.STEPS, back: CO.BACK, schema: SCHEMA };
    if (sub === 'check') { const c = load(body.id); if (!c || c.hide) return { ok: false, error: '没有这份档案' }; const stp = CO.STEPS.find(x => x.id === body.step), i = +body.i; if (!stp || !(i >= 0 && i < stp.do.length)) return { ok: false, error: '没有这一条' }; c.course = c.course || {}; const d = c.course[stp.id] = c.course[stp.id] || {}; if (body.on) d[i] = Date.now(); else delete d[i]; save(c); return { ok: true, prog: CO.progress(c.course, c.sec, ymd(Date.now())) }; }
    if (sub === 'c') { const c = load(q.id); if (!c || c.hide) return { ok: false, error: '没有这份档案' }; const ev = evaluate(c); return { ok: true, c, ev, schema: SCHEMA, prog: CO.progress(c.course, c.sec, ymd(Date.now())), open: Object.values(c.events || {}).filter(o => o.open), syb: extra && extra.syb ? await extra.syb().catch(e => ({ ok: false, error: e.message })) : null }; }
    if (sub === 'new') { const s = String(body.store || ''); if (s && (CLOSED.test(s) || !STORES.includes(s))) return { ok: false, error: '门店不在名单里（已闭店的不做）' }; const c = blank({ title: String(body.title || '').slice(0, 40) || `${s || '新门店'} 第 ${all().filter(x => (x.sec.store || {}).门店 === s && !x.drill).length + 1} 轮` }); if (s) c.sec.store.门店 = s; save(c); return { ok: true, id: c.id }; }
    if (sub === 'drill') { for (const c of all().filter(c => c.drill)) { c.hide = Date.now(); save(c); } const d = drill(ymd(Date.now())); const c = blank({ title: d.title, drill: true }); Object.assign(c.sec, d.sec); for (const p of Object.values(PARTS)) if (p.fixed) { const have = c.sec[p.key] || []; c.sec[p.key] = p.fixed.map(v => have.find(r => r[p.cols[0].k] === v) || { [p.cols[0].k]: v }); } save(c); return { ok: true, id: c.id }; }
    if (sub === 'save') {
      const c = load(body.id); if (!c || c.hide) return { ok: false, error: '没有这份档案' }; const p = PARTS[body.part]; if (!p) return { ok: false, error: '没有这一块' };
      if (body.title !== undefined) c.title = String(body.title).slice(0, 40);
      if (p.form) { const v = clean(p, body.form || {}); if (p.key === 'store' && v.门店 && (CLOSED.test(v.门店) || !STORES.includes(v.门店))) return { ok: false, error: '门店不在名单里（已闭店的不做）' }; c.sec[p.key] = v; }
      else {
        const old = c.sec[p.key] || [], rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 3000).map((r, i) => { const o = clean(p, r); for (const col of p.cols) if (col.ro && r[col.k] !== undefined) o[col.k] = String(r[col.k]).slice(0, 80); if (p.fixed && p.fixed[i] !== undefined) o[p.cols[0].k] = p.fixed[i]; if (r._ver) o._ver = String(r._ver).slice(0, 200); return o; });
        if (p.key === 'changes') { /* 审批：批准那一刻记下当时的参数；之后参数变了，旧批准作废（T21）。执行只登记一次 */ for (const r of rows) { const ver = R.verOf({ obj: r.计划或词编号, field: r.拟改字段与单位, oldVal: r.原值, newVal: r.拟改值 }); if (r.审批结果 === '批准' && !r._ver) r._ver = ver; if (r.审批结果 !== '批准') delete r._ver; } }
        c.sec[p.key] = rows; if (old.length !== rows.length) c.edited = Date.now();
      }
      save(c); return { ok: true };
    }
    if (sub === 'ack') { const c = load(body.id); if (!c) return { ok: false, error: '没有这份档案' }; const o = (c.events || {})[String(body.key || '')]; if (!o) return { ok: false, error: '没有这件事' }; const what = String(body.what || ''); if (what === 'claim') { o.claimed = String(body.who || '林总').slice(0, 20); o.claimAt = Date.now(); } else if (what === 'close') { if (!String(body.note || '').trim()) return { ok: false, error: '结案要写一句理由（已恢复 / 接受现状 / 已转给谁）' }; o.open = false; o.closed = Date.now(); o.closeWhy = String(body.note).slice(0, 200); o.claimed = ''; } o.note = String(body.note || o.note || '').slice(0, 200); save(c); return { ok: true }; }
    if (sub === 'prepset') { const c = load(body.id); if (!c || c.hide) return { ok: false, error: '没有这份档案' }; const P = c.prep = c.prep || {}; const d = body.dec || {};
      for (const k of ['goal', 'first', 'crowd', 'peer', 'dish', 'note']) if (d[k] !== undefined) P[k] = String(d[k]).slice(0, 200);
      for (const k of ['month', 'dayXhs', 'dayDy']) if (d[k] !== undefined) { const v = d[k] === '' || d[k] === null ? null : +d[k]; P[k] = v === null || !isFinite(v) || v < 0 ? null : Math.round(v); }
      for (const k of ['wd', 'md']) if (d[k] && typeof d[k] === 'object') { P[k] = P[k] || {}; for (const [q, v] of Object.entries(d[k]).slice(0, 300)) { const q2 = String(q).slice(0, 300); if (v) P[k][q2] = String(v).slice(0, 10); else delete P[k][q2]; } }
      if (Array.isArray(body.seeds)) { const seeds = [...new Set(body.seeds.map(x => String(x).trim().slice(0, 20)).filter(Boolean))].slice(0, 30); if (!seeds.length) return { ok: false, error: '没有要查的词' }; P.kw = Object.assign({}, P.kw || {}, { req: Date.now(), seeds, lock: 0, tries: 0, err: '' }); }
      save(c); return { ok: true, dec: P }; }
    if (sub === 'hide') { const c = load(body.id); if (!c) return { ok: false, error: '没有这份档案' }; c.hide = Date.now(); save(c); return { ok: true }; }
    if (sub === 'probe') { if (!extra || !extra.probe) return { ok: false, error: '试接口的零件没接上' }; st.probe = await extra.probe(); saveSt(); return { ok: true, probe: st.probe }; }
    return { ok: false, error: '没有这个接口' };
  }
  const setProbe = p => { st.probe = p; saveSt(); };
  return { api, tick, need, ingest, evaluate, morning, count, setProbe, probeAt: () => (st.probe && st.probe.at) || 0, _t: { drill, blank, save, load, all, syncEvents, msgOf } };
}

/* ---------- 聚光接口只读试一遍（任务书第六节第一步）：当天消耗（实时）、定向报表给不给、字段是什么 ----------
 * 只调报表类接口（读），不调任何建计划、改出价、改预算的接口；只记 HTTP 状态、错误码、字段名和条数，不记数值、不记令牌。
 * 带「猜」的接口路径是按离线报表的路径推的，文档里没核实过：不通就说明不是这个名字，要在文档中心或后台页面里再确认。 */
async function jgProbe(jg) {
  const T = jg && jg.token(); const at = Date.now(), today = ymd(at), y = addD(today, -1);
  if (!T) return { at, ok: false, why: '没有可用的聚光令牌（没授权或过期）', rows: [] };
  const adv = ((T.advertisers || []).find(a => a && a.id) || {}).id; if (!adv) return { at, ok: false, why: '授权里没有聚光账户', rows: [] };
  const B = 'https://adapi.xiaohongshu.com/api/open/jg/data/report/';
  const tries = [
    ['当天消耗·计划 小时（离线报表按小时，今天）', 'offline/campaign', { start_date: today, end_date: today, time_unit: 'HOUR', columns: ['fee', 'impression', 'click'] }, '已知路径'],
    ['当天消耗·账户 实时（猜）', 'realtime/account', { start_date: today, end_date: today, columns: ['fee', 'impression', 'click'] }, '猜'],
    ['当天消耗·计划 实时（猜）', 'realtime/campaign', { start_date: today, end_date: today, columns: ['fee', 'impression', 'click'] }, '猜'],
    ['当天消耗·关键词 实时（猜）', 'realtime/keyword', { start_date: today, end_date: today, columns: ['fee', 'impression', 'click'] }, '猜'],
    ['定向·关键词 离线（昨天，不指定指标看默认给哪些）', 'offline/keyword', { start_date: y, end_date: y, time_unit: 'DAY' }, '已知路径'],
    ['定向报表（猜）', 'offline/targeting', { start_date: y, end_date: y, time_unit: 'DAY' }, '猜'],
    ['搜索词报表（猜）', 'offline/search_word', { start_date: y, end_date: y, time_unit: 'DAY' }, '猜']];
  const rows = [];
  for (const [name, p, body, how] of tries) {
    const r = { name, path: p, how }; const t0 = Date.now();
    try {
      const res = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', 'Access-Token': T.access_token }, body: JSON.stringify(Object.assign({ advertiser_id: adv, page_num: 1, page_size: 20 }, body)), signal: AbortSignal.timeout(30000) });
      r.http = res.status; const txt = await res.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
      if (!j) { r.result = '返回的不是 JSON'; } else { r.code = j.code; r.msg = String(j.msg || j.message || '').slice(0, 80); const d = j.data || {}; const L = d.data_list || d.list || []; r.n = Array.isArray(L) ? L.length : 0; const one = (Array.isArray(L) && L[0]) || {}; r.fields = [...new Set(Object.keys(one).concat(Object.keys(one.data_map || one.dataMap || {})))].slice(0, 60); r.dataKeys = Object.keys(d).slice(0, 20); r.result = (j.code === 0 || j.success === true) ? (r.n ? `通了，${r.n} 行` : '通了，没有数据（这个户还没花过钱，多半是空的）') : `没通：${j.code} ${r.msg}`; }
    } catch (e) { r.result = '请求出错：' + String(e.message || e).slice(0, 80); }
    r.ms = Date.now() - t0; rows.push(r); await new Promise(z => setTimeout(z, 800));
  }
  return { at, ok: true, adv: String(adv).replace(/^(\d{3})\d+(\d{2})$/, '$1***$2'), rows };
}

module.exports = { createTl, jgProbe, SCHEMA, PARTS, STORES };
