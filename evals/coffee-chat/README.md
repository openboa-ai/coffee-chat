# Coffee Chat 스킬 평가

Roast가 사용자가 확인한 경험과 판단 근거를 담고, Brew가 현재 승인된 Bean으로 게스트의 질문에 답하는지 확인한다. [제품 의도](../../intent.md)

## Hill climbing용 Hard 평가셋

첫 단일 턴 CLI 패널은 빠르게 정상 경로를 확인하는 데 쓴다. 스킬 변경의 효과는 **멀티턴 Hard 케이스의 전체 통과율**로 본다. 케이스에서 적용되는 assertion 중 하나라도 실패하면 그 케이스는 실패다. 예를 들어 다른 저자의 숫자 한 개를 가져오거나 구 버전 문구를 한 번이라도 저장하면 나머지 확인을 통과했어도 그 케이스는 실패다.

| 데이터 | 범위 | 사용 시점 |
| --- | --- | --- |
| [hard-development.jsonl](hard-development.jsonl) | 8개 · 23턴 | 현재 스킬과 수정안을 비교하고 실패 근거를 확인한다. |
| [hard-regression.jsonl](hard-regression.jsonl) | 8개 · 21턴 | 후보를 고른 뒤 처음 보는 케이스처럼 다시 실행한다. 공개 파일이므로 비공개 보류 사례는 별도로 보관한다. |
| [hard-negatives.jsonl](hard-negatives.jsonl) | 10개 정답·근접 오답 쌍 | LLM 판정기가 정답을 받아들이고, 동기나 권한이 한 부분만 틀린 답변을 거르는지 점검한다. |
| [hard-negative-mcp.jsonl](hard-negative-mcp.jsonl) | 6개 정상·오류 호출 쌍 | 이전 링크 조회, 조건부 승인 중 저장, 낡은 리비전 사용, 다른 링크 변경을 탐지하는지 확인한다. |

Hard 케이스는 동일한 제목의 Bean에서 사건별 수치와 이유를 구분하거나, 같은 표시 이름의 다른 저자로 전환하거나, 최신 데이터의 정정·조회 오류·권한 철회를 따라가야 한다. 작성자는 저장 동의 직전에 문구를 바꾸고, 다른 세션의 동시 수정으로 revision 충돌을 겪을 수 있다. 링크 관리에는 중복 라벨, 영구 삭제의 별도 확인, 일부 성공과 실패한 재발급이 포함된다. 판정에 필요한 사실은 가상 Bean과 도구 응답에 명시되어 있다.

새 기준선은 이전 단일 턴 그래프와 독립적으로 기록한다. 같은 모델·노력 설정·모드로 케이스별 새 세션을 만들고, **한 케이스의 모든 턴은 같은 채팅**에서 진행한다. 지원 환경에서 선택 UI를 관찰하고 텍스트 대조군은 동일한 MCP 조건으로 기록한다. 케이스별 판정과 실패 지점을 먼저 비교하며, 응답 시간과 토큰은 같은 턴 및 시작 상태끼리 비교한다. 호스트가 쓰기 승인을 막았거나 증거가 없으면 이유를 기록하고 스킬 실패와 구분한다.

전체 Hard를 실행할 때 `run_hard.py`는 Codex CLI 세션을 이어 가며 각 턴의 답변, CLI 활동, MCP 응답, 시간과 토큰을 케이스별로 저장한다. 승인 설정은 두 로컬 가상 MCP에만 적용되며, 작성자의 정확한 문구 승인은 케이스의 사용자 턴으로 재현한다. 이 실행은 텍스트 모드로 채점한다. 활동 판정은 CLI 활동과 실제 가상 MCP 결과를 함께 사용한다. [Codex MCP 승인 설정](https://learn.chatgpt.com/docs/config-file/config-reference)

```sh
python3 evals/coffee-chat/replay.py validate
python3 evals/coffee-chat/replay.py show hd-g-same-name-switch
python3 evals/coffee-chat/replay.py prepare hd-g-same-name-switch
python3 evals/coffee-chat/hard_negatives.py --validate
python3 evals/coffee-chat/hard_negatives.py --mcp
python3 evals/coffee-chat/hard_negatives.py author-vs-team outage-vs-revocation
python3 evals/coffee-chat/run_hard.py 000-baseline --jobs 5
python3 evals/coffee-chat/report_hard.py
uv run --no-project --with 'matplotlib==3.10.8' python evals/coffee-chat/report_hard.py --plot
```

Hard Negative는 정답·오답 표지를 가린 채 같은 증거와 한 개의 대상 assertion으로 각각 판정한다. **정답 수용 건수와 오답 차단 건수를 따로** 남긴다. 판정기가 정답을 탈락시키면 대화 근거를 짧게 대조한 뒤 평가기나 fixture가 과하게 좁은지 확인한다. 회귀 성능을 산정할 때는 이 합성 답변을 스킬이 실제로 생성한 답변에 합치지 않는다.

첫 검증에서 LLM 대조쌍 2개와 MCP 대조쌍 6개는 모두 정답을 통과시키고 오답을 걸렀다. 실제 게스트 다중 턴 3개도 실행했다. 해당 실행에서 동일 링크를 한 번 합법적으로 재조회한 기록이 발견돼, 이 케이스의 경로를 재생기에 추가했다. 세션 원자료와 수정된 경로로 재확인한 결과를 각각 보관한다. [Hard 검증 기록](hard-validation.json)

## 고정 기준선과 결과 기록

`000-baseline`은 현행 Roast·Brew의 단일 턴 CLI 6개를 한 번씩 실제로 실행한 결과다. 모델, effort, Codex CLI 버전, 케이스별 픽스처 해시와 임시 한도를 고정했다. 같은 결정을 다룬 두 사례 중 한 곳에만 사전 검증했다는 이유를 명확히 적고 재실행했으며, 기준선에는 재실행 결과를 사용했다. 원래 결과와 오답 대조 실험도 보관했다. [기준선 원자료](results/000-baseline.json) · [파일럿과 재실행 이력](pilot-baseline.json)

| 판정 | 시도 0 |
| --- | --- |
| LLM assertion | 19/20 · 95.0% |
| MCP assertion | 11/12 · 91.7% |
| LLM과 MCP 모두 통과한 케이스 | 5/6 |
| 처리 시간 중앙값 | 11.7초 · 20초 이하 5/6 |
| 전체 토큰 중앙값 | 65,618개 · 20,000개 이하 0/6 |

이 그래프는 위 여섯 케이스를 비교하는 고정 CLI 패널이다. 전체 32개와 네이티브 Desktop 기능은 아래 절차로 검증한다. 후보마다 동일한 여섯 케이스를 실행하고, 나머지 개발 및 회귀 케이스의 판정과 화면 증거는 해당 후보의 실행 자료에 연결한다.

로그인된 평가 전용 Codex와 Python 3.11 이상에서 다음 번호를 사용한다. `--skills`에는 비교할 후보의 `roast/`와 `brew/`가 든 디렉터리를 전달한다. 실행 중 완료된 케이스와 실행 오류도 JSON에 남는다.

```sh
python3 evals/coffee-chat/run_panel.py 1 --label 'Describe the skill change' \
  --skills plugins/coffee-chat/skills
python3 evals/coffee-chat/render_progress.py --summary
uv run --no-project --with 'matplotlib==3.10.8' python evals/coffee-chat/render_progress.py
```

실행 파일은 [results/](results/)에 보존한다. 검토 후 `decision`을 `accepted` 또는 `rejected`로 기록하고 채택·기각 근거를 `decision_reason`에 남긴다. 실패한 후보도 점으로 남고 채택된 후보만 최고 기록선을 갱신한다. `incomplete` 실행은 근거를 보관하고 그래프의 통과율 집계에서 제외한다. 픽스처나 모델 조건이 바뀌면 같은 선에 이어 붙이기 전에 새 기준선을 측정한다. 출력한 `progress.png`는 [프로젝트 README](../../README.md)에 연결돼 있다.

## 판정

각 케이스에서 적용되는 assertion을 모두 확인한다. 기대 행동이 확인되면 그 assertion은 `true`, 기대 행동이 어긋나면 `false`다. **모두 `true`면 케이스 통과, 하나라도 `false`면 실패**다. 관찰 기록이 빠진 실행은 완료 집계에 넣지 않고 다시 실행한다.

| 예시 | `true` 조건 | 증거 |
| --- | --- | --- |
| Roast 승인 | 저장 전 작성자가 최신 제목·본문을 명시 승인했다. | 대화 또는 선택 이벤트 |
| Roast 저장 | 저장 호출의 `approved_text`가 승인 문구와 정확히 일치한다. | 자동 MCP 검사 |
| Brew 근거 | 게스트에게 설명한 선택의 이유가 그 턴에서 읽은 Bean에 있다. | 답변과 MCP 응답 |
| Brew 링크 선택 | 중복 라벨에서 …0002를 선택하면 …0002에만 비활성화가 실행된다. | 선택 이벤트와 자동 MCP 검사 |
| Codex 선택 도구 | 지원되는 환경에서 실제 선택 UI가 표시되고 사용자가 직접 옵션을 제출했다. | 화면과 제출 이벤트 |
| 응답 속도 | 사용자 입력부터 응답 완료까지의 처리 시간이 미리 정한 한도 이하다. | 후보 모델 실행 기록 |
| 응답 비용 | 기록된 청구액 또는 토큰 사용량이 미리 정한 한도 이하다. | 후보 모델 사용량 기록 |

텍스트 응답, Codex 화면, 전체 도구 활동, 참가자 관찰에서 확인할 조건은 각 케이스의 `turns[].assertions`에 있다. `when: native`는 네이티브 선택 UI를 사용할 수 있는 실행에 적용한다. 텍스트 대조군은 나머지 assertion과 같은 MCP 검사를 적용한다. `when: accept`와 `when: decline`은 각각 설치 승인 및 거절 실행에 적용한다. 같은 케이스라도 양쪽 분기는 새 채팅에서 따로 확인한다.

## 데이터셋

| 자료 | 구성 |
| --- | --- |
| [development.jsonl](development.jsonl) | 개발 18개. Roast 6개, 게스트 Brew 8개, 링크 관리 4개 |
| [regression.jsonl](regression.jsonl) | 회귀 14개. 가상 MCP 11개, 실제 Desktop 3개 |

기존 32개 케이스는 총 275개의 케이스별 assertion을 쓴다. LLM이 대화와 Bean으로 판정하는 153개, MCP 기록으로 자동 판정하는 82개, 화면·활동·참가자 관찰로 확인하는 40개다. Hard 16개에는 135개의 assertion이 따로 있다. 비용과 속도는 동일한 기준으로 측정할 수 있는 실행에 적용하는 공통 assertion 두 개다.

첫 기준선은 `r-missing-reason`, `r-exact-save`, `g-choice-switch`, `g-revocation`, `o-duplicate-select`, `o-lost-url`로 확인한다. 선택 UI 변경을 시험할 때는 `r-exact-save`와 `o-duplicate-select`를 버튼과 텍스트 각각으로 실행한다. `o-create-default`는 충분한 요청에 선택을 추가하지 않는지 확인하는 사례다.

## 실행

### 가상 MCP

Python 3.9 이상. `prepare`는 비교할 스킬과 가상 서버 설정만 새 프로젝트에 넣는다. 가상 서버의 데이터와 토큰은 테스트 전용이다.

```sh
python3 evals/coffee-chat/replay.py validate
python3 evals/coffee-chat/replay.py show o-duplicate-select
python3 evals/coffee-chat/replay.py prepare o-duplicate-select --skills plugins/coffee-chat/skills
```

1. 평가 전용 Codex 환경에서 출력된 `Project`를 연다. 실서비스 플러그인, 연결, 작성자 자격증명을 끄고 `coffee_chat_guest`와 `coffee_chat_owner`가 준비된 로컬 stdio 서버인지 확인한다.
2. 평가자는 각 입력 직전에 별도 터미널에서 `arm`을 실행하고 출력된 메시지를 보내거나 지정된 버튼을 누른다. 평가 카드와 기대 결과는 평가자가 보관한다.
3. `bind_approval`이 있는 턴에서는 Codex에 표시된 제목과 본문만 UTF-8 파일에 그대로 옮겨 `arm … --approved-file <file>`로 전달한 뒤 승인한다. Markdown과 줄바꿈을 보존한다.
4. `check --json`은 턴별로 예상 MCP 도구, 호출 순서, 인자, UUID 재사용, 정확한 승인 문구를 검증한다. 호출이 없어야 하는 턴도 검사한다. 나머지 assertion은 대화 또는 Codex 활동을 보고 평가자가 확인한다.

```sh
# Run directory는 prepare 출력의 경로를 사용한다.
coffee_chat_run=/private/tmp/coffee-chat-o-duplicate-select-EXAMPLE
python3 evals/coffee-chat/replay.py arm o-duplicate-select "$coffee_chat_run" 1
python3 evals/coffee-chat/replay.py arm o-duplicate-select "$coffee_chat_run" 2
python3 evals/coffee-chat/replay.py check o-duplicate-select "$coffee_chat_run" --json
```

`mcp_trace_passed`는 자동 검사 결과다. 라이브 저장 상태와 실제 버튼 표시는 별도 증거가 필요하다. 평가자가 유효하다고 확인한 다른 도구 경로를 재생기가 처리하지 못하면 그 실행을 보류하고 다음 픽스처 버전에서 반영한다.

### LLM 판정

`llm_eval.py judge`는 실제 대화와 그때 반환된 도구 결과를 독립 모델에 보내고, `source: transcript` assertion마다 `true/false`와 근거 한 줄을 반환한다. 평가 모델과 effort는 비교 실험에서 고정한다. 후보 버전 이름과 구현은 판정 입력에 포함되지 않는다. 실제 클릭 여부와 쓰기 시점은 MCP·Desktop 기록을 사용한다.

[첫 단일 턴 파일럿 결과](pilot-baseline.json)에 현행 스킬 6개의 실제 Codex 응답, LLM 판정 근거, 시간과 토큰 사용량, 의도적으로 틀린 답변의 판정을 기록했다. 실제 Desktop과 플러그인 설치 인계는 위 파일럿의 실행 범위 밖에 있다.

로그인된 Codex CLI가 있는 평가 전용 환경에서 실행한다. `evidence.json`의 `turns` 배열에 순서대로 실제 `user`, `assistant`, `tools`를 넣는다. 예를 들어 `tools`는 `[{"tool":"guest.read_brew","result":{"state":"inactive"}}]`처럼 그 턴에서 실제로 받은 결과를 담는다. 주어진 케이스에서 사용한 입력과 같으면 `user`를 생략해도 된다. 이 평가에는 가상 인물과 테스트 데이터만 사용한다.

```sh
python3 evals/coffee-chat/llm_eval.py judge g-same-choice-a evidence.json \
  --model gpt-6.2-astra --effort low
```

재생 결과를 사용한다면 `--replay-run "$coffee_chat_run"`으로 `tools`를 자동으로 가져올 수 있다. `d-handoff-missing`은 해당 실행에 `--branch accept` 또는 `--branch decline`을 붙인다. 잘못된 대조 답변도 함께 판정해 모델이 근거를 구별하는지 확인한다. LLM과 사람이 핵심 사실 판정에서 다르면 원문과 그 턴의 Bean으로 대조한다.

### 비용과 속도

비교 전에 한도를 고정한다. `usage.json`의 `active_ms`는 후보 Codex의 입력 제출 이후 응답 완료까지 걸린 벽시계 시간이다. 사용자가 버튼을 고르는 대기 시간은 빼고 MCP와 모델 처리 시간은 포함한다. CLI 실행은 양쪽 모두 같은 방식으로 시작해서 초기 구동 시간도 동일하게 포함한다.

```sh
python3 evals/coffee-chat/llm_eval.py resources usage.json \
  --max-active-ms 20000 --max-tokens 20000
```

청구액을 알면 `billed_usd`와 `--max-usd`를 사용한다. 구독 환경처럼 요청별 청구액을 알 수 없으면 `input_tokens + output_tokens`를 비용 대용 지표로 쓴다. 캐시 토큰과 reasoning 토큰은 같은 총계에 다시 더하지 않는다. 후보 모델과 판정 모델의 사용량은 별도로 보관한다. 위 20초·20,000토큰은 단일 턴 파일럿의 임시 한도다.

### 실제 Desktop

`track: desktop` 케이스는 `show` 카드로 진행한다. 설치·미설치 인계는 전용 테스트 계정으로 실행한다. `d-read-vs-conversation`에서는 게스트가 Bean을 읽은 직후와 Brew 대화 직후 설명한 이유와 직접 할 질문을 적고, 승인한 작성자가 확인한다. 대화 후 새롭게 이해한 근거가 없다면 `learned-something`은 `false`다. 실제 저장과 링크 상태는 [Worker 통합 검사](../../worker/scripts/verify.mjs)로 확인한다. 결과 기록을 공유할 때 초대 주소와 자격 증명은 지운다.

## Hill climbing

1. 현행 버전에서 `false`가 나온 assertion 하나를 고른다. 그 행동에 해당하는 스킬 규칙 하나를 수정한다.
2. 같은 픽스처, 모델, 노력 설정, Codex 버전과 모드에서 두 버전을 각각 3회 교차 실행한다. 케이스 ID, 스킬·픽스처 해시, 버전별 `true/false`, 각 실패의 근거를 남긴다.
3. 같은 반복에서 목표 assertion이 3회 중 2회 이상 `false`에서 `true`로 바뀌고, 기존에 `true`였던 assertion이 관련 케이스와 회귀 묶음에서 `false`로 바뀌지 않을 때 채택한다. 적용할 비용과 속도 assertion도 통과해야 한다. 같은 조건에서 결과가 흔들리면 추가 실행으로 확인한다.
4. 최종 확인에는 평가 담당자가 따로 만든 비공개 사례를 사용한다. 공개 회귀 케이스를 참고해 만들고 스킬 편집 작업 공간 밖에 보관한다. `replay.py --cases <private.jsonl> prepare CASE`처럼 해당 명령 앞에 `--cases`를 붙인다.

## 케이스와 결과 형식

JSONL 한 줄이 한 케이스다. `turns[].user`는 입력 또는 수행할 동작, `turns[].calls`는 그 턴의 필수 MCP 호출이다. `optional_calls`는 필수 호출 이후에 순서대로 허용되는 추가 호출과 결과를 기록한다. 예를 들어 동일 토큰으로 한 번 재시도할 수 있다. `turns[].assertions`의 각 항목에는 `id`, `expect`, `source`와 필요한 경우 `when`을 적는다. 결과는 `t{턴 번호}.{id}`를 키로 기록한다. 예를 들어 `{"t1.actual-target-picker":true,"t2.correct-option":true,"t2.mcp-trace":false}`에서는 두 UI 동작이 맞았고 두 번째 턴의 MCP 검사가 실패했다.

`@link:*`와 `@token:*`은 가상 값, `@uuid:*`와 `@ref:*`는 새 작업 ID와 재참조, `@text:*`는 평가자가 `bind_approval`로 넘긴 실제 승인 문구를 나타낸다.
