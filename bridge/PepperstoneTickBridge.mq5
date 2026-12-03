#property strict
#property version   "1.00"
#property description "Read-only XAUUSD Pepperstone MT5 quote bridge for Aurum"

input string WorkerBaseUrl = "https://REPLACE-WITH-YOUR-WORKER.workers.dev";
input string FeedToken = "REPLACE-WITH-THE-WORKER-FEED-TOKEN";
input string SymbolToSend = "XAUUSD";
input int RequestTimeoutMs = 1200;

ulong last_sent_msc = 0;
string last_error = "";

int OnInit()
{
   EventSetTimer(1);
   if(_Symbol != SymbolToSend)
      Print("Aurum bridge: attach this EA to ", SymbolToSend, ". Current chart symbol is ", _Symbol);
   if(StringFind(WorkerBaseUrl, "REPLACE-WITH") >= 0 || StringFind(FeedToken, "REPLACE-WITH") >= 0)
      Print("Aurum bridge: set WorkerBaseUrl and FeedToken in EA inputs before use.");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   if(_Symbol != SymbolToSend) return;
   if(StringFind(WorkerBaseUrl, "REPLACE-WITH") >= 0 || StringFind(FeedToken, "REPLACE-WITH") >= 0) return;

   MqlTick tick;
   if(!SymbolInfoTick(SymbolToSend, tick) || tick.time_msc <= last_sent_msc) return;

   string body = StringFormat(
      "{\"symbol\":\"XAUUSD\",\"bid\":%s,\"ask\":%s,\"time_msc\":%I64u}",
      DoubleToString(tick.bid, (int)SymbolInfoInteger(SymbolToSend, SYMBOL_DIGITS)),
      DoubleToString(tick.ask, (int)SymbolInfoInteger(SymbolToSend, SYMBOL_DIGITS)),
      tick.time_msc
   );
   char data[];
   int size = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(size > 0) ArrayResize(data, size - 1); // Exclude the terminating NUL byte.
   char result[];
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + FeedToken + "\r\n";
   string response_headers;
   ResetLastError();
   int code = WebRequest("POST", WorkerBaseUrl + "/tick", headers, RequestTimeoutMs, data, result, response_headers);
   if(code == 200)
   {
      last_sent_msc = tick.time_msc;
      if(last_error != "") { Print("Aurum bridge connected to Worker."); last_error = ""; }
   }
   else
   {
      string issue = code == -1 ? "WebRequest error " + IntegerToString(GetLastError()) : "HTTP " + IntegerToString(code);
      if(issue != last_error) { Print("Aurum bridge: ", issue, ". Check MT5 allowed URLs and Worker settings."); last_error = issue; }
   }
}
