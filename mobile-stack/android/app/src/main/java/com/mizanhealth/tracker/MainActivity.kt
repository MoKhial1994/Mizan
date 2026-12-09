package com.mizanhealth.tracker

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ActivityTrackingPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
