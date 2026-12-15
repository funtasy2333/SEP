import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import * as shared from '../index'
import { isPlainObject, isRecord } from './guards'

class SampleClass {
  value = 1
}

describe('isRecord', () => {
  it('returns true for plain objects, null-prototype objects, and class/built-in instances', () => {
    expect(isRecord({})).toBe(true)
    expect(isRecord({ a: 1 })).toBe(true)
    expect(isRecord(Object.create(null))).toBe(true)
    expect(isRecord(new Date())).toBe(true)
    expect(isRecord(new Map())).toBe(true)
    expect(isRecord(new Set())).toBe(true)
    expect(isRecord(/abc/)).toBe(true)
    expect(isRecord(new SampleClass())).toBe(true)
  })

  it('returns false for null, undefined, arrays, primitives, and functions', () => {
    expect(isRecord(null)).toBe(false)
    expect(isRecord(undefined)).toBe(false)
    expect(isRecord([])).toBe(false)
    expect(isRecord([1, 2])).toBe(false)
    expect(isRecord(0)).toBe(false)
    expect(isRecord('')).toBe(false)
    expect(isRecord(true)).toBe(false)
    expect(isRecord(Symbol('s'))).toBe(false)
    expect(isRecord(1n)).toBe(false)
    expect(isRecord(() => {})).toBe(false)
  })
})

describe('isPlainObject', () => {
  it('returns true for Object.prototype, null-prototype, and cross-realm plain objects', () => {
    expect(isPlainObject({})).toBe(true)
    expect(isPlainObject({ a: 1 })).toBe(true)
    expect(isPlainObject(Object.create(null))).toBe(true)
    expect(isPlainObject(runInNewContext('({ a: 1 })'))).toBe(true)
    expect(isPlainObject(runInNewContext('Object.create(null)'))).toBe(true)
  })

  it('returns false for built-in objects, class instances, custom prototypes, arrays, null, and primitives', () => {
    expect(isPlainObject(new Date())).toBe(false)
    expect(isPlainObject(new Map())).toBe(false)
    expect(isPlainObject(new Set())).toBe(false)
    expect(isPlainObject(/abc/)).toBe(false)
    expect(isPlainObject(Math)).toBe(false)
    expect(isPlainObject(JSON)).toBe(false)
    expect(isPlainObject(new SampleClass())).toBe(false)
    expect(isPlainObject(runInNewContext('new Date()'))).toBe(false)
    expect(isPlainObject(runInNewContext('new (class Foo {})()'))).toBe(false)
    expect(isPlainObject(Object.create({ a: 1 }))).toBe(false)
    expect(isPlainObject(null)).toBe(false)
    expect(isPlainObject(undefined)).toBe(false)
    expect(isPlainObject([])).toBe(false)
    expect(isPlainObject(42)).toBe(false)
    expect(isPlainObject('str')).toBe(false)
    expect(isPlainObject(false)).toBe(false)
    expect(isPlainObject(() => {})).toBe(false)
  })
})

describe('shared index re-export', () => {
  it('re-exports isRecord and isPlainObject', () => {
    expect(shared.isRecord).toBe(isRecord)
    expect(shared.isPlainObject).toBe(isPlainObject)
  })
})
