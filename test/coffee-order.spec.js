const CHECKOUT_PAGE = '../miniprogram/packageWeStoreCoffee/pages/checkout/checkout.js'
const SKU_PAGE = '../miniprogram/packageWeStoreCoffee/pages/sku-picker/sku-picker.js'

const OPENID = 'anonymous'
const ORDERS_KEY = `orders_${OPENID}`
const ACTIVE_ORDER_KEY = `active_order_${OPENID}`

function createEnv() {
  const storage = {}
  const wxApi = {
    storage,
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value },
    removeStorageSync: (key) => { delete storage[key] },
    showToast: jest.fn(),
    navigateTo: jest.fn(),
    reLaunch: jest.fn(),
    navigateBack: jest.fn(),
    getWindowInfo: () => ({ statusBarHeight: 20, windowWidth: 375 }),
    getMenuButtonBoundingClientRect: () => ({ top: 26, bottom: 58, height: 32 }),
    chooseAddress: jest.fn(),
    requestPayment: jest.fn()
  }
  return { wxApi, storage }
}

function loadPage(relativePath, wxApi) {
  let registered = null
  global.wx = wxApi
  global.Page = (descriptor) => { registered = descriptor }
  global.getApp = () => ({})
  jest.resetModules()
  jest.isolateModules(() => {
    if (relativePath === CHECKOUT_PAGE) {
      require('../miniprogram/packageWeStoreCoffee/pages/checkout/checkout')
    } else {
      require('../miniprogram/packageWeStoreCoffee/pages/sku-picker/sku-picker')
    }
  })
  const page = {
    ...registered,
    data: JSON.parse(JSON.stringify(registered.data))
  }
  page.setData = function setData(patch) {
    this.data = { ...this.data, ...patch }
  }
  return page
}

function createOrderFromSku(wxApi) {
  const skuPage = loadPage(SKU_PAGE, wxApi)
  skuPage.onLoad({ drinkId: 289 })
  skuPage.onTapConfirm({ currentTarget: { dataset: { mode: 'append' } } })
  const target = wxApi.navigateTo.mock.calls[0][0].url
  const orderId = target.split('orderId=')[1]
  return orderId
}

function openCheckout(wxApi, orderId) {
  const checkoutPage = loadPage(CHECKOUT_PAGE, wxApi)
  checkoutPage.onLoad({ orderId })
  wxApi.chooseAddress.mockImplementation(({ success }) => success({
    userName: '张三',
    telNumber: '13800000000',
    provinceName: '广东省',
    cityName: '深圳市',
    countyName: '南山区',
    detailInfo: '科技园'
  }))
  checkoutPage.onTapChooseAddress()
  return checkoutPage
}

describe('咖啡点单支付结果', () => {
  test('用户在收银台取消：订单退回待支付，订单与购物车保留，页面不卡在支付中', () => {
    const { wxApi, storage } = createEnv()
    const orderId = createOrderFromSku(wxApi)
    const page = openCheckout(wxApi, orderId)

    wxApi.requestPayment.mockImplementation(({ fail }) => {
      fail({ errMsg: 'requestPayment:fail cancel' })
    })
    page.onTapPay()

    const order = storage[ORDERS_KEY].find(item => item.orderId === orderId)
    expect(order.status).toBe('pending')
    expect(order.items).toHaveLength(1)
    expect(order.items[0].drinkName).toBe('美式')
    expect(storage[ACTIVE_ORDER_KEY]).toBe(orderId)
    expect(page.data.paying).toBe(false)
    expect(page.data.paid).toBe(false)
    const toastTitles = wxApi.showToast.mock.calls.map(call => call[0].title)
    expect(toastTitles).not.toContain('支付成功')
    expect(toastTitles).toContain('支付已取消')
  })

  test('支付失败（非取消）：订单同样保持待支付，可重新发起支付', () => {
    const { wxApi, storage } = createEnv()
    const orderId = createOrderFromSku(wxApi)
    const page = openCheckout(wxApi, orderId)

    wxApi.requestPayment.mockImplementation(({ fail }) => {
      fail({ errMsg: 'requestPayment:fail' })
    })
    page.onTapPay()

    const order = storage[ORDERS_KEY].find(item => item.orderId === orderId)
    expect(order.status).toBe('pending')
    expect(storage[ACTIVE_ORDER_KEY]).toBe(orderId)
    expect(page.data.paying).toBe(false)
    expect(page.data.paid).toBe(false)
    const toastTitles = wxApi.showToast.mock.calls.map(call => call[0].title)
    expect(toastTitles).toContain('支付失败，请重试')
  })

  test('真正支付成功：订单落 paid，进行中订单指针清掉', () => {
    const { wxApi, storage } = createEnv()
    const orderId = createOrderFromSku(wxApi)
    const page = openCheckout(wxApi, orderId)

    wxApi.requestPayment.mockImplementation(({ success }) => {
      success({ errMsg: 'requestPayment:ok' })
    })
    page.onTapPay()

    const order = storage[ORDERS_KEY].find(item => item.orderId === orderId)
    expect(order.status).toBe('paid')
    expect(order.payMethod).toBe('wxpay')
    expect(storage[ACTIVE_ORDER_KEY]).toBeUndefined()
    expect(page.data.paying).toBe(false)
    expect(page.data.paid).toBe(true)
    const toastTitles = wxApi.showToast.mock.calls.map(call => call[0].title)
    expect(toastTitles).toContain('支付成功')
  })

  test('环境不支持 requestPayment：不模拟成功，页面退出支付中且订单保留', () => {
    const { wxApi, storage } = createEnv()
    const orderId = createOrderFromSku(wxApi)
    const page = openCheckout(wxApi, orderId)

    delete wxApi.requestPayment
    page.onTapPay()

    const order = storage[ORDERS_KEY].find(item => item.orderId === orderId)
    expect(order.status).not.toBe('paid')
    expect(storage[ACTIVE_ORDER_KEY]).toBe(orderId)
    expect(page.data.paying).toBe(false)
    expect(page.data.paid).toBe(false)
    const toastTitles = wxApi.showToast.mock.calls.map(call => call[0].title)
    expect(toastTitles).toContain('当前环境不支持支付')
  })
})
