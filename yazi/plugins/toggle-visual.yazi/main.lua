--- @sync entry

local M = {}
local in_select = true

function M:entry()
	-- is_visual 已弃用(#4101),可视模式即"非 normal"
	if cx.active.mode.is_normal then
		ya.emit("visual_mode", {})
		in_select = true
	elseif in_select then
		ya.emit("escape", {})
		ya.emit("visual_mode", { unset = true })
		in_select = false
	else
		ya.emit("escape", {})
		ya.emit("visual_mode", {})
		in_select = true
	end
end

return M
