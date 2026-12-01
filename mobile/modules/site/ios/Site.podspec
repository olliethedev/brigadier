Pod::Spec.new do |s|
  s.name           = 'Site'
  s.version        = '1.0.0'
  s.summary        = "A session's local site, live, in a web view whose traffic rides the phone's link to the computer"
  s.author         = 'Syncra SRL'
  s.homepage       = 'https://brigadier.sh'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
end
