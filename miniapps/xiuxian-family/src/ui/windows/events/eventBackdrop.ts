/**
 * 事件弹窗「点击窗外空白处」的桥：WindowLayer 在弹窗遮罩被点中时询问当前事件窗，
 * 由事件窗决定是否按最高档结算本次（返回 true = 已处理，不再直接关窗）；返回 false 时外壳按默认关窗。
 */
type BackdropHandler = () => boolean;

let handler: BackdropHandler | null = null;

export function setEventBackdropHandler(fn: BackdropHandler | null): void {
  handler = fn;
}

export function triggerEventBackdrop(): boolean {
  return handler ? handler() : false;
}
