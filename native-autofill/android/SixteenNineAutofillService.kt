package com.onaltiyadokuz.passwordmanager.autofill

import android.service.autofill.AutofillService
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest

/**
 * Android AutofillService scaffold for websites and native apps.
 * Credentials are read only after the main app unlocks a vault and
 * writes a short-lived encrypted fill session. The master password
 * never enters this service.
 */
class SixteenNineAutofillService : AutofillService() {
  override fun onFillRequest(request: FillRequest, cancellationSignal: android.os.CancellationSignal, callback: FillCallback) {
    callback.onSuccess(null)
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    callback.onSuccess()
  }
}
