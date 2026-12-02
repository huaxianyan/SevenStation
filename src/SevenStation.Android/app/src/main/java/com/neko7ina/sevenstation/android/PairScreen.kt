package com.neko7ina.sevenstation.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp

/**
 * First screen before a Core is connected: type the address and token, or scan the QR code shown
 * by Control. Native Material 3, not mixed with the web visual language.
 */
@Composable
fun PairScreen(
    initial: WebTarget?,
    onConnect: (WebTarget) -> Unit,
) {
    val focus = LocalFocusManager.current
    var address by rememberSaveable { mutableStateOf(initial?.baseUrl ?: "") }
    var token by rememberSaveable { mutableStateOf(initial?.token ?: "") }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    var scanning by rememberSaveable { mutableStateOf(false) }

    val invalidText = stringResource(R.string.pair_invalid)
    val emptyText = stringResource(R.string.pair_empty)
    val scanInvalidText = stringResource(R.string.scan_invalid)

    if (scanning) {
        QrScanner(
            onScanned = { raw ->
                scanning = false
                val target = WebTarget.parse(raw)
                if (target == null) problem = scanInvalidText else onConnect(target)
            },
            onCancel = { scanning = false },
        )
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(modifier = Modifier.widthIn(max = 420.dp)) {
            Text(
                text = stringResource(R.string.pair_title),
                style = MaterialTheme.typography.headlineSmall,
            )

            Spacer(Modifier.height(8.dp))

            Text(
                text = stringResource(R.string.pair_intro),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            Spacer(Modifier.height(24.dp))

            OutlinedTextField(
                value = address,
                onValueChange = {
                    address = it
                    problem = null
                },
                label = { Text(stringResource(R.string.pair_url_label)) },
                placeholder = { Text("192.168.1.5:8787") },
                singleLine = true,
                isError = problem != null,
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Uri,
                    imeAction = ImeAction.Next,
                ),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(12.dp))

            OutlinedTextField(
                value = token,
                onValueChange = {
                    token = it
                    problem = null
                },
                label = { Text(stringResource(R.string.pair_token_label)) },
                singleLine = true,
                isError = problem != null,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done,
                ),
                modifier = Modifier.fillMaxWidth(),
            )

            if (problem != null) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = problem!!,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }

            Spacer(Modifier.height(20.dp))

            Button(
                onClick = {
                    focus.clearFocus()
                    if (address.isBlank() || token.isBlank()) {
                        problem = emptyText
                        return@Button
                    }
                    val target = WebTarget.fromParts(address, token)
                    if (target == null) {
                        problem = invalidText
                        return@Button
                    }
                    onConnect(target)
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(stringResource(R.string.pair_connect))
            }

            Spacer(Modifier.height(8.dp))

            FilledTonalButton(
                onClick = {
                    focus.clearFocus()
                    problem = null
                    scanning = true
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(stringResource(R.string.pair_scan))
            }
        }
    }
}
