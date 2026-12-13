# OpenCode Free Factory `v2.3.5` — Model Benchmark Results

- **Generated UTC**: `2026-12-13T20:27:26.066Z`
- **CLI**: `<USERPROFILE>\AppData\Roaming\ai.opencode.desktop\cli\2.4.5-x64\opencode-cli.exe`
- **Total Runs**: **152** across **24** model-provider routes
- **Billing Notice**: All runs record local `opencode.db` cost (`db_recorded_cost`); external provider billing remains `UNVERIFIED_EXTERNAL_BILLING`. DB-recorded `$0` is **not** proof of zero external billing.

## Role Rankings Summary (Measured)

| Model ID (`provider/model`) | Samples | Conf | Pass Rate | Tool Rate | Reliability | TTFT p50 | p50 (ms) | p95 (ms) | Out TPS | Maestro | Executor | Auditor | Writing | Notes / Error |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `cohere/north-mini-code-1.0` | 8 | `high` | 88% | 100% | 100% | 3446 | 7529 | 36790 | 35.19 | **91** | **89** | **81** | 100 | OK |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | 8 | `high` | 100% | 100% | 100% | 6963 | 21114 | 55591 | 17.24 | **89** | **87** | **93** | 100 | OK |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 8 | `high` | 88% | 100% | 100% | 4755 | 25024 | 52335 | 26.73 | **89** | **82** | **86** | 100 | OK |
| `tokenharbor/deepseek-v4.1-flash:free` | 8 | `high` | 75% | 100% | 100% | 4411 | 13603 | 39919 | 64.13 | **90** | **81** | **88** | 100 | OK |
| `amd-tokenlab/DeepSeek-V4-Flash` | 8 | `high` | 75% | 100% | 100% | 4505 | 18586 | 28627 | 39.26 | **92** | **81** | **86** | 65 | OK |
| `tokenharbor/deepseek-v4-flash:free` | 8 | `high` | 75% | 100% | 100% | 5677 | 17364 | 55694 | 50.01 | **86** | **77** | **79** | 100 | OK |
| `google/gemini-3.5-flash-lite` | 8 | `high` | 75% | 100% | 75% | 4351 | 14986 | 60803 | 20.5 | **22** | **76** | **92** | 100 | OK |
| `amd-tokenlab/DeepSeek-V4.1-Flash` | 8 | `high` | 75% | 100% | 100% | 4659 | 19850 | 44566 | 30.06 | **86** | **75** | **77** | 0 | OK |
| `amd-tokenlab/Qwen3.8-27B` | 8 | `medium` | 63% | 100% | 63% | 5942 | 12517 | 58249 | 21.07 | **21** | **72** | **12** | 100 | OK |
| `inferall/nvidia/nemotron-3-ultra-550b-a55b` | 8 | `high` | 50% | 100% | 88% | 8147 | 11547 | 45334 | 11.52 | **86** | **67** | **4** | 0 | OK |
| `opencode/deepseek-v4.1-flash-free` | 8 | `high` | 38% | 100% | 100% | 5467 | 3917 | 31061 | 7.31 | **21** | **55** | **6** | 0 | OK |
| `nvidia/minimaxai/minimax-m3.1-flash` | 8 | `medium` | 38% | 100% | 38% | 8732 | 13239 | 38682 | 4.4 | **25** | **55** | **15** | 100 | OK |
| `opencode/flint-v1.1-free` | 8 | `high` | 38% | 100% | 100% | 3751 | 4782 | 10307 | 22.94 | **23** | **55** | **9** | 0 | OK |
| `opencode/iceman-free` | 8 | `high` | 25% | 100% | 88% | 4228 | 3266 | 8923 | 5.31 | **26** | **55** | **9** | 0 | OK |
| `opencode/mimo-v2.6-flash-free` | 8 | `high` | 38% | 100% | 100% | 4889 | 3989 | 26162 | 9.41 | **22** | **55** | **7** | 0 | OK |
| `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | 8 | `high` | 38% | 100% | 100% | 5295 | 4288 | 31111 | 7.29 | **23** | **55** | **6** | 0 | OK |
| `google/gemma-4-26b-a4b-it` | 3 | `medium` | 33% | 0% | 33% | 3831 | 4149 | 4149 | 0.48 | **27** | **38** | **10** | 0 | OK |
| `pendra/deepseek-v4-flash` | 3 | `medium` | 0% | 0% | 100% | n/a | 2725 | 2847 | n/a | **24** | **32** | **10** | 0 | OK |
| `groq/openai/gpt-oss-120b` | 3 | `medium` | 0% | 0% | 100% | n/a | 3584 | 4508 | n/a | **20** | **31** | **10** | 0 | Request too large for model `openai/gpt-oss-120b` in organization `org |
| `groq/qwen/qwen3.8-27b` | 3 | `medium` | 0% | 0% | 100% | n/a | 3410 | 3496 | n/a | **21** | **31** | **10** | 0 | Request too large for model `qwen/qwen3.8-27b` in organization `org_RE |
| `nvidia/moonshotai/kimi-k3.1-pro` | 3 | `medium` | 33% | 0% | 33% | 21461 | 25625 | 25625 | 0.2 | **24** | **30** | **7** | 0 | OK |
| `kilo/recursive/flint-v1.1:free` | 3 | `medium` | 0% | 100% | 0% | n/a | n/a | n/a | n/a | **12** | **30** | **0** | 0 | OK |
| `inferx/Qwen3.6-35B-A3B-FP8` | 3 | `medium` | 0% | 0% | 0% | n/a | n/a | n/a | n/a | **7** | **3** | **0** | 0 | OK |
| `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | 3 | `medium` | 0% | 0% | 0% | n/a | n/a | n/a | n/a | **10** | **3** | **0** | 0 | OK |

## Raw Run Log

| Task | Stage | Model ID | Status | Latency (ms) | TTFT (ms) | Tool Calls | HTTP | Evidence |
|---|---:|---|---|---:|---:|---|---:|---|
| `screen_latency` | 1 | `opencode/deepseek-v4.1-flash-free` | `pass` | 6398 | 5467 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 5639 | 5157 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `nvidia/minimaxai/minimax-m3.1-flash` | `pass` | 6371 | 5264 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 6689 | 6204 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `opencode/deepseek-v4.1-flash-free` | `pass` | 9353 | 7072 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_tool_call` | 1 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 9720 | 7153 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_tool_call` | 1 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 11697 | 7163 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_tool_call` | 1 | `nvidia/minimaxai/minimax-m3.1-flash` | `pass` | 13239 | 8732 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 30320 | 4850 | 6/6 | - | nodeTestExit=0 |
| `screen_mini_code` | 1 | `opencode/deepseek-v4.1-flash-free` | `pass` | 31061 | 4743 | 4/4 | - | nodeTestExit=0 |
| `screen_mini_code` | 1 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 30852 | 6214 | 4/4 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `opencode/flint-v1.1-free` | `pass` | 4334 | 4051 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 5842 | 5441 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 4777 | 4505 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `opencode/flint-v1.1-free` | `pass` | 5077 | 3751 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `nvidia/minimaxai/minimax-m3.1-flash` | `timeout` | 40129 | 19657 | 3/3 | - | Timed out after 40000ms |
| `screen_tool_call` | 1 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 8140 | 5430 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_tool_call` | 1 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 7575 | 4793 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `opencode/flint-v1.1-free` | `pass` | 10307 | 2606 | 5/5 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `opencode/iceman-free` | `pass` | 4652 | 4228 | 0/0 | - | PONG text matched (PONG) |
| `screen_mini_code` | 1 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 17364 | 6204 | 4/4 | - | nodeTestExit=0 |
| `screen_tool_call` | 1 | `opencode/iceman-free` | `pass` | 8923 | 5013 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 19013 | 4518 | 5/5 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `nvidia/moonshotai/kimi-k3.1-pro` | `pass` | 25625 | 21461 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `amd-tokenlab/Qwen3.8-27B` | `pass` | 7066 | 6717 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `amd-tokenlab/Qwen3.8-27B` | `pass` | 10956 | 5942 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_latency` | 1 | `inferx/Qwen3.6-35B-A3B-FP8` | `timeout` | 35117 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_tool_call` | 1 | `nvidia/moonshotai/kimi-k3.1-pro` | `timeout` | 35126 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_mini_code` | 1 | `opencode/iceman-free` | `timeout` | 40134 | 8192 | 4/4 | - | Timed out after 40000ms |
| `screen_mini_code` | 1 | `amd-tokenlab/Qwen3.8-27B` | `pass` | 24742 | 5206 | 4/4 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `opencode/mimo-v2.6-flash-free` | `pass` | 4671 | 4384 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `opencode/mimo-v2.6-flash-free` | `pass` | 10989 | 5213 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_latency` | 1 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 15637 | 14671 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `inferx/Qwen3.6-35B-A3B-FP8` | `timeout` | 35137 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_tool_call` | 1 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 11547 | 8270 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `nvidia/moonshotai/kimi-k3.1-pro` | `timeout` | 40119 | n/a | 0/0 | - | Timed out after 40000ms |
| `screen_mini_code` | 1 | `opencode/mimo-v2.6-flash-free` | `pass` | 26162 | 4889 | 5/5 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `google/gemini-3.5-flash-lite` | `pass` | 2888 | 2661 | 0/0 | - | PONG text matched (PONG) |
| `screen_latency` | 1 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 9160 | 8498 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 7601 | 5463 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 29914 | 8147 | 4/4 | - | nodeTestExit=0 |
| `screen_tool_call` | 1 | `google/gemini-3.5-flash-lite` | `pass` | 16721 | 8201 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_latency` | 1 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 5281 | 5072 | 0/0 | - | PONG text matched (PONG) |
| `screen_mini_code` | 1 | `inferx/Qwen3.6-35B-A3B-FP8` | `timeout` | 40146 | n/a | 0/0 | - | Timed out after 40000ms |
| `screen_tool_call` | 1 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 7991 | 5295 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 21114 | 10203 | 4/4 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 3651 | 3454 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 5004 | 3535 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_mini_code` | 1 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 11674 | 3911 | 4/4 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `cohere/north-mini-code-1.0` | `pass` | 2997 | 2737 | 0/0 | - | PONG text matched (PONG) |
| `screen_mini_code` | 1 | `google/gemini-3.5-flash-lite` | `timeout` | 40137 | 3274 | 6/7 | - | Timed out after 40000ms |
| `screen_latency` | 1 | `kilo/recursive/flint-v1.1:free` | `timeout` | 35159 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_mini_code` | 1 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 31111 | 14634 | 4/4 | - | nodeTestExit=0 |
| `screen_latency` | 1 | `google/gemma-4-26b-a4b-it` | `pass` | 4149 | 3831 | 0/0 | - | PONG text matched (PONG) |
| `screen_tool_call` | 1 | `cohere/north-mini-code-1.0` | `pass` | 4735 | 3680 | 1/1 | - | usedRead=true,jsonOk=true,tokenOk=true |
| `screen_latency` | 1 | `groq/openai/gpt-oss-120b` | `fail` | 4508 | n/a | 0/0 | 413 | Unexpected text:  |
| `screen_tool_call` | 1 | `groq/openai/gpt-oss-120b` | `fail` | 3584 | n/a | 0/0 | 413 | usedRead=false,jsonOk=false,tokenOk=false |
| `screen_mini_code` | 1 | `cohere/north-mini-code-1.0` | `pass` | 7529 | 3446 | 4/4 | - | nodeTestExit=0 |
| `screen_mini_code` | 1 | `groq/openai/gpt-oss-120b` | `fail` | 3450 | n/a | 0/0 | 413 | nodeTestExit=1 |
| `screen_latency` | 1 | `pendra/deepseek-v4-flash` | `fail` | 2847 | n/a | 0/0 | - | Unexpected text:  |
| `screen_tool_call` | 1 | `pendra/deepseek-v4-flash` | `fail` | 2683 | n/a | 0/0 | - | usedRead=false,jsonOk=false,tokenOk=false |
| `screen_latency` | 1 | `groq/qwen/qwen3.8-27b` | `fail` | 3496 | n/a | 0/0 | 413 | Unexpected text:  |
| `screen_mini_code` | 1 | `pendra/deepseek-v4-flash` | `fail` | 2725 | n/a | 0/0 | - | nodeTestExit=1 |
| `screen_tool_call` | 1 | `groq/qwen/qwen3.8-27b` | `fail` | 3410 | n/a | 0/0 | 413 | usedRead=false,jsonOk=false,tokenOk=false |
| `screen_mini_code` | 1 | `groq/qwen/qwen3.8-27b` | `fail` | 3136 | n/a | 0/0 | 413 | nodeTestExit=1 |
| `screen_tool_call` | 1 | `kilo/recursive/flint-v1.1:free` | `timeout` | 35165 | 9721 | 1/1 | - | Timed out after 35000ms |
| `screen_tool_call` | 1 | `google/gemma-4-26b-a4b-it` | `timeout` | 35136 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_mini_code` | 1 | `kilo/recursive/flint-v1.1:free` | `timeout` | 40213 | 37613 | 1/1 | - | Timed out after 40000ms |
| `screen_mini_code` | 1 | `google/gemma-4-26b-a4b-it` | `timeout` | 40121 | n/a | 0/0 | - | Timed out after 40000ms |
| `screen_latency` | 1 | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | `timeout` | 35117 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_tool_call` | 1 | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | `timeout` | 35198 | n/a | 0/0 | - | Timed out after 35000ms |
| `screen_mini_code` | 1 | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | `timeout` | 40117 | n/a | 0/0 | - | Timed out after 40000ms |
| `maestro_plan_arch` | 2 | `opencode/flint-v1.1-free` | `fail` | 9125 | n/a | 0/0 | - | Empty plan response |
| `maestro_plan_arch` | 2 | `cohere/north-mini-code-1.0` | `pass` | 14126 | 5578 | 5/5 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `executor_bugfix_tests` | 2 | `opencode/flint-v1.1-free` | `fail` | 4664 | n/a | 0/0 | - | testExit=1,hasNormalize=false,assertCount=6 |
| `executor_refactor_ps51` | 2 | `opencode/flint-v1.1-free` | `fail` | 4782 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `maestro_plan_arch` | 2 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 25024 | 6818 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `auditor_diff_review` | 2 | `opencode/flint-v1.1-free` | `fail` | 6400 | n/a | 0/0 | - | Empty audit response |
| `executor_bugfix_tests` | 2 | `cohere/north-mini-code-1.0` | `pass` | 14932 | 3679 | 12/12 | - | testExit=0,hasNormalize=true,assertCount=10 |
| `writing_en_ar` | 2 | `opencode/flint-v1.1-free` | `fail` | 4320 | n/a | 0/0 | - | Response is not valid JSON |
| `maestro_plan_arch` | 2 | `opencode/mimo-v2.6-flash-free` | `fail` | 3735 | n/a | 0/0 | - | Empty plan response |
| `executor_bugfix_tests` | 2 | `opencode/mimo-v2.6-flash-free` | `fail` | 3989 | n/a | 0/0 | - | testExit=1,hasNormalize=false,assertCount=6 |
| `executor_refactor_ps51` | 2 | `opencode/mimo-v2.6-flash-free` | `fail` | 6978 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `auditor_diff_review` | 2 | `opencode/mimo-v2.6-flash-free` | `fail` | 3444 | n/a | 0/0 | - | Empty audit response |
| `writing_en_ar` | 2 | `opencode/mimo-v2.6-flash-free` | `fail` | 3895 | n/a | 0/0 | - | Response is not valid JSON |
| `maestro_plan_arch` | 2 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 55694 | 7714 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `executor_bugfix_tests` | 2 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 32969 | 5352 | 8/8 | - | testExit=0,hasNormalize=true,assertCount=16 |
| `maestro_plan_arch` | 2 | `opencode/deepseek-v4.1-flash-free` | `fail` | 3628 | n/a | 0/0 | - | Empty plan response |
| `executor_bugfix_tests` | 2 | `opencode/deepseek-v4.1-flash-free` | `fail` | 3760 | n/a | 0/0 | - | testExit=1,hasNormalize=false,assertCount=6 |
| `executor_refactor_ps51` | 2 | `opencode/deepseek-v4.1-flash-free` | `fail` | 3738 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `executor_refactor_ps51` | 2 | `cohere/north-mini-code-1.0` | `pass` | 36790 | 3617 | 9/9 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `auditor_diff_review` | 2 | `opencode/deepseek-v4.1-flash-free` | `fail` | 4151 | n/a | 0/0 | - | Empty audit response |
| `writing_en_ar` | 2 | `opencode/deepseek-v4.1-flash-free` | `fail` | 3917 | n/a | 0/0 | - | Response is not valid JSON |
| `maestro_plan_arch` | 2 | `opencode/iceman-free` | `fail` | 3166 | n/a | 0/0 | - | Empty plan response |
| `executor_bugfix_tests` | 2 | `opencode/iceman-free` | `fail` | 3187 | n/a | 0/0 | - | testExit=1,hasNormalize=false,assertCount=6 |
| `auditor_diff_review` | 2 | `cohere/north-mini-code-1.0` | `fail` | 16658 | 3132 | 5/5 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=2 |
| `executor_refactor_ps51` | 2 | `opencode/iceman-free` | `fail` | 3637 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `writing_en_ar` | 2 | `cohere/north-mini-code-1.0` | `pass` | 4017 | 3215 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `auditor_diff_review` | 2 | `opencode/iceman-free` | `fail` | 3266 | n/a | 0/0 | - | Empty audit response |
| `writing_en_ar` | 2 | `opencode/iceman-free` | `fail` | 3118 | n/a | 0/0 | - | Response is not valid JSON |
| `executor_bugfix_tests` | 2 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 38141 | 5677 | 8/8 | - | testExit=0,hasNormalize=true,assertCount=12 |
| `executor_refactor_ps51` | 2 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 37484 | 4755 | 11/11 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `maestro_plan_arch` | 2 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 25946 | 4194 | 4/4 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `executor_bugfix_tests` | 2 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 18586 | 4766 | 8/8 | - | testExit=0,hasNormalize=true,assertCount=10 |
| `executor_refactor_ps51` | 2 | `tokenharbor/deepseek-v4-flash:free` | `fail` | 41073 | 6058 | 9/9 | - | calcExit=0,psExit=0,ascii=true,cleanPs=false |
| `maestro_plan_arch` | 2 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 45334 | 7238 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `auditor_diff_review` | 2 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 52335 | 5881 | 7/7 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=1 |
| `executor_refactor_ps51` | 2 | `amd-tokenlab/DeepSeek-V4-Flash` | `pass` | 20131 | 4694 | 9/9 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `writing_en_ar` | 2 | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | `pass` | 26718 | 25163 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `auditor_diff_review` | 2 | `amd-tokenlab/DeepSeek-V4-Flash` | `fail` | 28627 | 4203 | 7/7 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=1 |
| `auditor_diff_review` | 2 | `tokenharbor/deepseek-v4-flash:free` | `fail` | 50926 | 5264 | 5/7 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=2 |
| `writing_en_ar` | 2 | `amd-tokenlab/DeepSeek-V4-Flash` | `fail` | 5752 | 3993 | 0/0 | - | enOk=false,msaOk=true,egyOk=true |
| `writing_en_ar` | 2 | `tokenharbor/deepseek-v4-flash:free` | `pass` | 10886 | 10697 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `maestro_plan_arch` | 2 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 13603 | 4046 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `executor_bugfix_tests` | 2 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `timeout` | 75129 | 12675 | 7/7 | - | Timed out after 75000ms |
| `executor_refactor_ps51` | 2 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `fail` | 3594 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `maestro_plan_arch` | 2 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 44895 | 6963 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `auditor_diff_review` | 2 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `fail` | 3851 | n/a | 0/0 | - | Empty audit response |
| `writing_en_ar` | 2 | `inferall/nvidia/nemotron-3-ultra-550b-a55b` | `fail` | 3845 | n/a | 0/0 | - | Response is not valid JSON |
| `maestro_plan_arch` | 2 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 3606 | n/a | 0/0 | - | Empty plan response |
| `executor_bugfix_tests` | 2 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 17580 | 3999 | 8/8 | - | testExit=0,hasNormalize=true,assertCount=20 |
| `executor_bugfix_tests` | 2 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 4641 | n/a | 0/0 | - | testExit=1,hasNormalize=false,assertCount=6 |
| `executor_refactor_ps51` | 2 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 4288 | n/a | 0/0 | - | calcExit=1,psExit=1,ascii=true,cleanPs=false |
| `auditor_diff_review` | 2 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 3630 | n/a | 0/0 | - | Empty audit response |
| `writing_en_ar` | 2 | `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | `fail` | 4170 | n/a | 0/0 | - | Response is not valid JSON |
| `executor_refactor_ps51` | 2 | `tokenharbor/deepseek-v4.1-flash:free` | `fail` | 24895 | 4411 | 10/10 | - | calcExit=0,psExit=0,ascii=true,cleanPs=false |
| `maestro_plan_arch` | 2 | `amd-tokenlab/Qwen3.8-27B` | `timeout` | 75129 | 7148 | 4/4 | - | Timed out after 75000ms |
| `executor_bugfix_tests` | 2 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 55591 | 10529 | 7/7 | - | testExit=0,hasNormalize=true,assertCount=12 |
| `auditor_diff_review` | 2 | `tokenharbor/deepseek-v4.1-flash:free` | `fail` | 39919 | 3657 | 8/10 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=1 |
| `writing_en_ar` | 2 | `tokenharbor/deepseek-v4.1-flash:free` | `pass` | 8103 | 7904 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `executor_refactor_ps51` | 2 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 27431 | 6536 | 7/7 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `maestro_plan_arch` | 2 | `google/gemini-3.5-flash-lite` | `timeout` | 75136 | 2945 | 17/19 | - | Timed out after 75000ms |
| `executor_bugfix_tests` | 2 | `amd-tokenlab/Qwen3.8-27B` | `timeout` | 75120 | 11505 | 5/5 | - | Timed out after 75000ms |
| `auditor_diff_review` | 2 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 35875 | 9114 | 4/4 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=0 |
| `writing_en_ar` | 2 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `pass` | 14874 | 5743 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `executor_bugfix_tests` | 2 | `google/gemini-3.5-flash-lite` | `pass` | 58002 | 6680 | 12/13 | - | testExit=0,hasNormalize=true,assertCount=10 |
| `executor_refactor_ps51` | 2 | `amd-tokenlab/Qwen3.8-27B` | `pass` | 58249 | 4673 | 7/7 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `maestro_plan_arch` | 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `timeout` | 75126 | 14855 | 3/3 | - | Timed out after 75000ms |
| `executor_refactor_ps51` | 2 | `google/gemini-3.5-flash-lite` | `pass` | 60803 | 4351 | 11/12 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `auditor_diff_review` | 2 | `google/gemini-3.5-flash-lite` | `pass` | 6435 | 2841 | 5/5 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=0 |
| `writing_en_ar` | 2 | `google/gemini-3.5-flash-lite` | `pass` | 14986 | 7481 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `auditor_diff_review` | 2 | `amd-tokenlab/Qwen3.8-27B` | `timeout` | 75119 | 6848 | 6/6 | - | Timed out after 75000ms |
| `writing_en_ar` | 2 | `amd-tokenlab/Qwen3.8-27B` | `pass` | 12517 | 6846 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
| `executor_bugfix_tests` | 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `timeout` | 75119 | 8463 | 11/13 | - | Timed out after 75000ms |
| `maestro_plan_arch` | 2 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 44566 | 4416 | 3/3 | - | deps=true,tradeoff=true,nonce=true,zeroDeps=true,maxBody=true |
| `executor_bugfix_tests` | 2 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 26826 | 4659 | 7/7 | - | testExit=0,hasNormalize=true,assertCount=21 |
| `executor_refactor_ps51` | 2 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `pass` | 19850 | 4777 | 7/7 | - | calcExit=0,psExit=0,ascii=true,cleanPs=true |
| `executor_refactor_ps51` | 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `timeout` | 75124 | 16490 | 8/8 | - | Timed out after 75000ms |
| `auditor_diff_review` | 2 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `fail` | 24404 | 3665 | 5/5 | - | defects=3/3(auth=true,traversal=true,swallowed=true),fp=1 |
| `writing_en_ar` | 2 | `amd-tokenlab/DeepSeek-V4.1-Flash` | `fail` | 15458 | 3379 | 0/0 | - | Response is not valid JSON |
| `auditor_diff_review` | 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `timeout` | 75134 | 16477 | 2/2 | - | Timed out after 75000ms |
| `writing_en_ar` | 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `pass` | 38682 | 19205 | 0/0 | - | enOk=true,msaOk=true,egyOk=true |
