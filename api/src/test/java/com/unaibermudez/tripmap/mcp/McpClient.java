package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.UnsupportedEncodingException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Un asistente de mentira que habla las dos generaciones del protocolo. */
class McpClient {

    enum Era {
        MODERN, LEGACY
    }

    private static final JsonMapper JSON = JsonMapper.shared();

    private final MockMvcTester mvc;

    McpClient(MockMvcTester mvc) {
        this.mvc = mvc;
    }

    MockMvcTester.MockMvcRequestBuilder request(Era era, String token, String method, Map<String, Object> params) {
        Map<String, Object> sent = new LinkedHashMap<>(params);
        var request = mvc.post().uri("/mcp").contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.ACCEPT, "application/json, text/event-stream");
        if (token != null) {
            request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
        }
        if (era == Era.MODERN) {
            sent.put("_meta", Map.of("io.modelcontextprotocol/protocolVersion", "2026-07-28",
                    "io.modelcontextprotocol/clientCapabilities", Map.of()));
            request.header("MCP-Protocol-Version", "2026-07-28").header("Mcp-Method", method);
            if (params.get("name") instanceof String name) {
                request.header("Mcp-Name", name);
            }
        } else if (!method.equals("initialize")) {
            request.header("MCP-Protocol-Version", "2025-11-25");
        }
        return request.content(JSON.writeValueAsString(
                Map.of("jsonrpc", "2.0", "id", 1, "method", method, "params", sent)));
    }

    MvcTestResult send(Era era, String token, String method, Map<String, Object> params) {
        return request(era, token, method, params).exchange();
    }

    /** Lo que contesta el protocolo, tras comprobar que no es un error suyo. */
    JsonNode result(Era era, String token, String method, Map<String, Object> params) {
        MvcTestResult response = send(era, token, method, params);
        assertThat(response).hasStatus(HttpStatus.OK);
        JsonNode body = JSON.readTree(body(response));
        assertThat(body.has("error")).as(body.toString()).isFalse();
        return body.get("result");
    }

    record Answer(boolean error, String text) {

        JsonNode json() {
            assertThat(error).as(text).isFalse();
            return JSON.readTree(text);
        }
    }

    Answer call(Era era, String token, String tool, Map<String, Object> arguments) {
        JsonNode result = result(era, token, "tools/call", Map.of("name", tool, "arguments", arguments));
        return new Answer(result.path("isError").asBoolean(false), result.at("/content/0/text").asString());
    }

    List<String> tools(Era era, String token) {
        return result(era, token, "tools/list", Map.of()).get("tools").valueStream()
                .map(tool -> tool.get("name").asString()).toList();
    }

    static String body(MvcTestResult result) {
        try {
            return result.getResponse().getContentAsString();
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
