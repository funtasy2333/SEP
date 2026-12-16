/** 判断值是否为非 null、非数组的对象（含普通对象、Object.create(null) 及类实例）。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 判断值是否为普通对象（含同/跨 realm 的字面量对象与 Object.create(null)，
 * 排除数组、Date、Map、RegExp、类实例、自定义原型对象等）。
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  if (Object.prototype.toString.call(value) !== '[object Object]') return false
  const proto = Object.getPrototypeOf(value)
  return proto === null || Object.getPrototypeOf(proto) === null
}
