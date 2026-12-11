-- Autocmds are automatically loaded on the VeryLazy event
-- Default autocmds that are always set: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/autocmds.lua
--
-- Add any additional autocmds here
-- with `vim.api.nvim_create_autocmd`
--
-- Or remove existing autocmds by their group name (which is prefixed with `lazyvim_` for the defaults)
-- e.g. vim.api.nvim_del_augroup_by_name("lazyvim_wrap_spell")
--
--

-- Reload files (including hidden buffers) changed outside of nvim. Skip while typing a command, since
-- :checktime can prompt (changed file + unsaved edits) and would interrupt input.
vim.fn.timer_start(1000, function()
  if vim.fn.mode() == "c" or vim.fn.getcmdwintype() ~= "" then
    return
  end
  -- A bare :checktime only checks buffers visible in a window, so check each loaded buffer explicitly.
  for _, buf in ipairs(vim.api.nvim_list_bufs()) do
    if vim.api.nvim_buf_is_loaded(buf) then
      vim.cmd.checktime(buf)
    end
  end
end, { ["repeat"] = -1 })
